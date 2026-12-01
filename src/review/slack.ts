import bolt from '@slack/bolt';
import type { App } from '../app.js';
import type { Notifier } from '../agent/pipeline.js';
import type { HealthReport } from '../monitor/health.js';
import { REJECT_REASONS, type Escalation, type Recommendation, type RejectReason, type Verdict } from '../types.js';
import { decide } from './actions.js';

const { App: BoltApp } = bolt;

interface Ref { c: string; r: string; a?: number }
const ref = (v: string): Ref => JSON.parse(v) as Ref;

type Block = Record<string, unknown>;
const mrkdwn = (text: string) => ({ type: 'mrkdwn', text });
const slackEsc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

export function recommendationBlocks(app: App, rec: Recommendation): Block[] {
  const { config, scope } = app.client(rec.clientId);
  const post = scope.getPost(rec.postId);
  const r = rec.rank;
  const blocks: Block[] = [
    { type: 'header', text: { type: 'plain_text', text: `${config.name}: ${r.decision === 'surface' ? 'worth joining' : 'needs a person'}` } },
    { type: 'section', text: mrkdwn(`>${slackEsc(post?.text ?? '').replace(/\n/g, '\n>')}\n<${post?.url}|${slackEsc(post?.author ?? '')} on ${post?.source}>`) },
    { type: 'context', elements: [mrkdwn(`score ${r.score.toFixed(2)} · confidence ${r.confidence.toFixed(2)}${r.risks.length ? ` · risks: ${r.risks.join(', ')}` : ''}\n${r.reasons.map((x) => `• ${slackEsc(x)}`).join('\n')}`)] },
  ];
  rec.angles.forEach((a, i) => {
    const flags = a.claims.filter((c) => !c.supported).map((c) => `:warning: ${slackEsc(c.text)}`).join('\n');
    blocks.push({ type: 'divider' });
    blocks.push({ type: 'section', text: mrkdwn(`*${slackEsc(a.title)}*\n${slackEsc(a.draft)}${flags ? `\n${flags}` : ''}`) });
    blocks.push({ type: 'actions', elements: [
      { type: 'button', style: 'primary', action_id: 'signal_approve', text: { type: 'plain_text', text: 'Approve' }, value: JSON.stringify({ c: rec.clientId, r: rec.id, a: i }) },
      { type: 'button', action_id: 'signal_edit', text: { type: 'plain_text', text: 'Edit' }, value: JSON.stringify({ c: rec.clientId, r: rec.id, a: i }) },
    ] });
  });
  blocks.push({ type: 'actions', elements: [
    ...(rec.angles.length ? [] : [{ type: 'button', style: 'primary', action_id: 'signal_approve', text: { type: 'plain_text', text: 'Worth engaging' }, value: JSON.stringify({ c: rec.clientId, r: rec.id }) }]),
    { type: 'button', style: 'danger', action_id: 'signal_reject', text: { type: 'plain_text', text: 'Reject' }, value: JSON.stringify({ c: rec.clientId, r: rec.id }) },
  ] });
  return blocks;
}

function escalationText(clientName: string, esc: Escalation, health: HealthReport): string {
  const top = health.topRejectReasons.map((x) => `${x.reason.replace('_', ' ')} (${x.count})`).join(', ');
  return `:rotating_light: *${clientName}: Signal stopped surfacing posts and needs a person.*\n${esc.summary}.${top ? `\nTop rejection reasons: ${top}.` : ''}\nRecommendations are held until someone resolves this in the review UI.`;
}

export function startSlack(app: App): { notifier: Notifier; start: () => Promise<void> } {
  const { slackBotToken, slackAppToken, slackChannel } = app.env;
  if (!slackBotToken || !slackAppToken || !slackChannel) {
    throw new Error('Slack needs SLACK_BOT_TOKEN, SLACK_APP_TOKEN and SLACK_CHANNEL');
  }
  const slack = new BoltApp({ token: slackBotToken, appToken: slackAppToken, socketMode: true });

  async function record(r: Ref, verdict: Verdict, user: string, extra: { reason?: RejectReason; editedText?: string }) {
    const { config, scope } = app.client(r.c);
    const { newEscalation, health } = decide(scope, config, { recommendationId: r.r, reviewer: `slack:${user}`, channel: 'slack', verdict, ...extra });
    if (newEscalation) await slack.client.chat.postMessage({ channel: slackChannel!, text: escalationText(config.name, newEscalation, health) });
  }

  slack.action('signal_approve', async ({ ack, action, body, respond }) => {
    await ack();
    const r = ref((action as { value: string }).value);
    await record(r, 'approved', body.user.id, {});
    await respond({ replace_original: true, text: `:white_check_mark: Approved by <@${body.user.id}>. Post it from your own account.` });
  });

  slack.action('signal_reject', async ({ ack, action, body, client }) => {
    await ack();
    await client.views.open({
      trigger_id: (body as { trigger_id: string }).trigger_id,
      view: {
        type: 'modal', callback_id: 'signal_reject_modal', private_metadata: (action as { value: string }).value,
        title: { type: 'plain_text', text: 'Reject' }, submit: { type: 'plain_text', text: 'Reject' },
        blocks: [{ type: 'input', block_id: 'reason', label: { type: 'plain_text', text: 'Why?' },
          element: { type: 'static_select', action_id: 'v', options: REJECT_REASONS.map((x) => ({ text: { type: 'plain_text', text: x.replace('_', ' ') }, value: x })) } }],
      },
    });
  });

  slack.view('signal_reject_modal', async ({ ack, view, body }) => {
    await ack();
    const reason = view.state.values.reason?.v?.selected_option?.value as RejectReason;
    await record(ref(view.private_metadata), 'rejected', body.user.id, { reason });
  });

  slack.action('signal_edit', async ({ ack, action, body, client }) => {
    await ack();
    const r = ref((action as { value: string }).value);
    const rec = app.client(r.c).scope.getRecommendation(r.r);
    await client.views.open({
      trigger_id: (body as { trigger_id: string }).trigger_id,
      view: {
        type: 'modal', callback_id: 'signal_edit_modal', private_metadata: JSON.stringify(r),
        title: { type: 'plain_text', text: 'Edit draft' }, submit: { type: 'plain_text', text: 'Save' },
        blocks: [{ type: 'input', block_id: 'text', label: { type: 'plain_text', text: 'Draft' },
          element: { type: 'plain_text_input', action_id: 'v', multiline: true, max_length: 280, initial_value: rec?.angles[r.a ?? 0]?.draft ?? '' } }],
      },
    });
  });

  slack.view('signal_edit_modal', async ({ ack, view, body }) => {
    await ack();
    const editedText = view.state.values.text?.v?.value ?? '';
    await record(ref(view.private_metadata), 'edited', body.user.id, { editedText });
  });

  const notifier: Notifier = {
    async recommendation(rec) {
      await slack.client.chat.postMessage({ channel: slackChannel, text: `New conversation for ${rec.clientId}`, blocks: recommendationBlocks(app, rec) as never });
    },
    async escalation(esc, health) {
      await slack.client.chat.postMessage({ channel: slackChannel, text: escalationText(app.client(esc.clientId).config.name, esc, health) });
    },
  };

  return { notifier, start: async () => { await slack.start(); console.log('Signal Slack bot connected (Socket Mode)'); } };
}
