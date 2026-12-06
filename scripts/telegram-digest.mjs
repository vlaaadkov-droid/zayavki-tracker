// Утренний дайджест просроченных заявок в Telegram (запускается через GitHub Actions cron)
const SUPABASE_URL = (process.env.SUPABASE_URL || '').trim().replace(/\/$/, '');
const SUPABASE_SERVICE_ROLE_KEY = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
const TELEGRAM_BOT_TOKEN = (process.env.TELEGRAM_BOT_TOKEN || '').trim();
const FALLBACK_CHAT_ID = (process.env.TELEGRAM_CHAT_ID || '').trim();
const APP_URL = (process.env.APP_URL || 'https://d5dn9geub09r5jiumj4o.xxg4zr82.apigw.yandexcloud.net/').trim();
const FORCE_SEND = process.env.FORCE_SEND === 'true';

if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY || !TELEGRAM_BOT_TOKEN) {
  console.log(
    'Skip Telegram digest: missing SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, or TELEGRAM_BOT_TOKEN secret.'
  );
  process.exit(0);
}

const ACTIVE_STATUSES = new Set([
  'draft',
  'waiting_invoice',
  'waiting_approval',
  'in_delivery',
  'partial',
]);

const MS_PER_DAY = 86_400_000;

function escapeHtml(text) {
  return String(text ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

async function supabaseGet(path, extraHeaders = {}) {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, {
    headers: {
      apikey: SUPABASE_SERVICE_ROLE_KEY,
      Authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`,
      ...extraHeaders,
    },
  });
  if (!res.ok) {
    throw new Error(`Supabase REST ${path} failed (${res.status}): ${await res.text()}`);
  }
  return res.json();
}

async function supabaseGetAll(path, pageSize = 1000) {
  const rows = [];
  for (let page = 0; page < 100; page += 1) {
    const offset = page * pageSize;
    const chunk = await supabaseGet(path, {
      Range: `${offset}-${offset + pageSize - 1}`,
    });
    if (!Array.isArray(chunk) || chunk.length === 0) break;
    rows.push(...chunk);
    if (chunk.length < pageSize) break;
  }
  return rows;
}

function getLocalDateStartMs(ms) {
  const d = new Date(ms);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
}

function parseDateYmdMs(dateStr) {
  if (!dateStr) return null;
  const m = String(dateStr).trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return null;
  const dt = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return Number.isNaN(dt.getTime()) ? null : dt.getTime();
}

function evaluateSla(req, settings, nowMs) {
  const status = req.status;
  if (!ACTIVE_STATUSES.has(status)) return { level: 'none', days: 0, hint: '' };

  if ((status === 'in_delivery' || status === 'partial') && req.expected_delivery_date) {
    const expMs = parseDateYmdMs(req.expected_delivery_date);
    if (expMs !== null) {
      const overdueDays = Math.floor((getLocalDateStartMs(nowMs) - expMs) / MS_PER_DAY);
      if (overdueDays <= 0) return { level: 'none', days: 0, hint: '' };
      if (overdueDays <= 2) {
        return {
          level: 'warning',
          days: overdueDays,
          hint: `Ожидалась ${req.expected_delivery_date} (+${overdueDays} дн.)`,
        };
      }
      return {
        level: 'danger',
        days: overdueDays,
        hint: `Просрочка доставки с ${req.expected_delivery_date} (${overdueDays} дн.)`,
      };
    }
  }

  const updatedMs = Date.parse(req.status_updated_at);
  const days = Number.isNaN(updatedMs) ? 0 : Math.max(0, Math.floor((nowMs - updatedMs) / MS_PER_DAY));

  const supplyName = settings.supply_name || 'Антон';
  const directorName = (settings.director_name || 'Руководитель').toLowerCase();

  let warn = null;
  let danger = null;
  let warnHint = '';
  let dangerHint = '';

  if (status === 'waiting_invoice') {
    warn = settings.sla_waiting_invoice_warn ?? 2;
    danger = settings.sla_waiting_invoice_danger ?? 4;
    warnHint = `Счёт задерживается (> ${warn} дн.)`;
    dangerHint = `Напомнить: ${supplyName} (счёт)`;
  } else if (status === 'waiting_approval') {
    warn = settings.sla_waiting_approval_warn ?? 1;
    danger = settings.sla_waiting_approval_danger ?? 3;
    warnHint = `Согласование затягивается (> ${warn} дн.)`;
    dangerHint = `Напомнить (${directorName})`;
  } else if (status === 'in_delivery') {
    warn = settings.sla_in_delivery_warn ?? 7;
    danger = settings.sla_in_delivery_danger ?? 14;
    warnHint = `Доставка затягивается (> ${warn} дн.)`;
    dangerHint = 'Уточнить доставку';
  }

  if (warn === null || danger === null) return { level: 'none', days, hint: '' };
  if (days > danger) return { level: 'danger', days, hint: dangerHint };
  if (days > warn) return { level: 'warning', days, hint: warnHint };
  return { level: 'none', days, hint: '' };
}

async function sendTelegram(chatId, htmlText) {
  const res = await fetch(`https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}/sendMessage`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      chat_id: chatId,
      text: htmlText,
      parse_mode: 'HTML',
      disable_web_page_preview: true,
    }),
  });
  if (!res.ok) {
    throw new Error(`Telegram API failed (${res.status}): ${await res.text()}`);
  }
}

const USER_SETTINGS_SELECT = [
  'user_id',
  'telegram_chat_id',
  'telegram_digest_enabled',
  'supply_name',
  'director_name',
  'sla_waiting_invoice_warn',
  'sla_waiting_invoice_danger',
  'sla_waiting_approval_warn',
  'sla_waiting_approval_danger',
  'sla_in_delivery_warn',
  'sla_in_delivery_danger',
].join(',');

const SLA_ACTIVE_STATUS_FILTER = 'status=in.(waiting_invoice,waiting_approval,in_delivery,partial)';

async function main() {
  const nowMs = Date.now();
  const settingsList = await supabaseGetAll(`user_settings?select=${USER_SETTINGS_SELECT}`);
  const requests = await supabaseGetAll(
    `requests?select=id,user_id,title,status,status_updated_at,invoice_number,expected_delivery_date&${SLA_ACTIVE_STATUS_FILTER}&order=created_at.desc`
  );

  const byUser = new Map();
  for (const r of requests) {
    if (!r.user_id) continue;
    const list = byUser.get(r.user_id) || [];
    list.push(r);
    byUser.set(r.user_id, list);
  }

  let sentCount = 0;
  for (const settings of settingsList) {
    const chatId = (settings.telegram_chat_id || FALLBACK_CHAT_ID || '').trim();
    if (!chatId) continue;
    if (!settings.telegram_digest_enabled && !FORCE_SEND) continue;

    const userRequests = byUser.get(settings.user_id) || [];
    const overdue = [];
    for (const r of userRequests) {
      const sla = evaluateSla(r, settings, nowMs);
      if (sla.level === 'warning' || sla.level === 'danger') {
        overdue.push({ req: r, ...sla });
      }
    }

    if (overdue.length === 0 && !FORCE_SEND) continue;

    if (overdue.length === 0) {
      await sendTelegram(
        chatId,
        `✅ <b>Утренний дайджест закупок</b>\n\nПросроченных заявок на сегодня нет.\n<a href="${escapeHtml(APP_URL)}">Открыть трекер заявок</a>`
      );
      sentCount += 1;
      continue;
    }

    overdue.sort((a, b) => {
      const rank = (lvl) => (lvl === 'danger' ? 2 : 1);
      return rank(b.level) - rank(a.level) || b.days - a.days;
    });

    const supplyCount = overdue.filter((o) => o.req.status === 'waiting_invoice').length;
    const directorCount = overdue.filter((o) => o.req.status === 'waiting_approval').length;
    const deliveryCount = overdue.filter(
      (o) => o.req.status === 'in_delivery' || o.req.status === 'partial'
    ).length;

    const supplyName = settings.supply_name || 'Антон';
    const directorName = settings.director_name || 'Руководитель';

    const parts = [];
    if (supplyCount > 0) parts.push(`• Счёт (${escapeHtml(supplyName)}): <b>${supplyCount}</b>`);
    if (directorCount > 0) parts.push(`• Согласование (${escapeHtml(directorName)}): <b>${directorCount}</b>`);
    if (deliveryCount > 0) parts.push(`• Доставка / частичный приход: <b>${deliveryCount}</b>`);

    const lines = overdue.slice(0, 10).map((o) => {
      const icon = o.level === 'danger' ? '🔴' : '🟠';
      const inv = o.req.invoice_number ? ` (сч. № ${escapeHtml(o.req.invoice_number)})` : '';
      return `${icon} <b>${escapeHtml(o.req.id)}</b> — ${escapeHtml(o.req.title)}${inv}\n   <i>${escapeHtml(o.hint)}</i>`;
    });

    const tail = overdue.length > 10 ? `\n\n…и ещё ${overdue.length - 10} просроч. заявок.` : '';
    const msg = [
      `📋 <b>Утренний дайджест закупок</b> (просрочено: ${overdue.length})`,
      '',
      ...parts,
      '',
      ...lines,
      tail,
      '',
      `<a href="${escapeHtml(APP_URL)}">Открыть трекер заявок</a>`,
    ]
      .filter((l, i, arr) => !(l === '' && arr[i - 1] === ''))
      .join('\n');

    await sendTelegram(chatId, msg);
    sentCount += 1;
  }

  console.log(`Telegram digest completed. Messages sent: ${sentCount}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
