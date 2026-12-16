// ====== CONFIGURAÇÃO (edite aqui) ======
const TZ = 'America/Recife';
const STEP = 10;                         // grade de horários, em minutos
const DEFAULT_BLOCKS = [[480, 690], [780, 1140]]; // seg–sáb: 08:00–11:30 e 13:00–19:00 (intervalo 11:30–13:00)
const SCHEDULE = { 0: [[420, 780]] };    // domingo: 07:00–13:00 (sem intervalo)
const CLOSED_DAYS = [];                  // dias da semana sem atendimento (0 = domingo)
const LOCK_DURING_BREAK = false;         // true = bloqueia o site inteiro também no intervalo de almoço
const MAX_DAYS = 30;                     // quantos dias à frente pode agendar
const MAX_ACTIVE_PER_PHONE = 2;          // limite de agendamentos futuros por telefone

// Preços de combos = soma dos serviços (ajuste se quiser desconto).
// Durações de serviços avulsos são estimadas a partir dos seus combos.
const SERVICES = [
  { id: 'degrade', name: 'Corte degradê', price: 28, min: 40, group: 'Serviços' },
  { id: 'social', name: 'Corte social', price: 23, min: 30, group: 'Serviços' },
  { id: 'barba', name: 'Barba', price: 18, min: 30, group: 'Serviços' },
  { id: 'pigmentacao', name: 'Pigmentação', price: 18, min: 40, group: 'Serviços' },
  { id: 'pezinho', name: 'Pezinho', price: 8, min: 10, group: 'Serviços' },
  { id: 'sobrancelha', name: 'Sobrancelha', price: 8, min: 10, group: 'Serviços' },
  { id: 'deg-pig', name: 'Degradê + pigmentação', price: 46, min: 80, group: 'Combos' },
  { id: 'deg-sob', name: 'Degradê + sobrancelha', price: 36, min: 50, group: 'Combos' },
  { id: 'deg-bar', name: 'Degradê + barba', price: 46, min: 60, group: 'Combos' },
  { id: 'deg-bar-sob', name: 'Degradê + barba + sobrancelha', price: 54, min: 70, group: 'Combos' },
  { id: 'soc-bar', name: 'Social + barba', price: 41, min: 50, group: 'Combos' },
  { id: 'soc-sob', name: 'Social + sobrancelha', price: 31, min: 40, group: 'Combos' },
  { id: 'soc-bar-sob', name: 'Social + barba + sobrancelha', price: 49, min: 45, group: 'Combos' },
  { id: 'soc-tint', name: 'Social + tintura', price: 41, min: 50, group: 'Combos' },
  { id: 'deg-bar-sob-pig', name: 'Degradê + barba + sobrancelha + pigmentação', price: 72, min: 90, group: 'Combos' },
  { id: 'soc-sob-tint', name: 'Social + sobrancelha + tintura', price: 49, min: 60, group: 'Combos' },
  { id: 'soc-sob-tint-bar', name: 'Social + sobrancelha + tintura + barba', price: 67, min: 75, group: 'Combos' },
];
const demand = (m) => (m <= 20 ? 'baixa' : m <= 50 ? 'média' : 'alta');

// ====== UTILITÁRIOS ======
const json = (d, s = 200, h = {}) =>
  new Response(JSON.stringify(d), { status: s, headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...h } });

function nowLocal() {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }).formatToParts(new Date()).map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, min: (+p.hour % 24) * 60 + +p.minute };
}
const dayNum = (d) => Math.round(Date.parse(d + 'T12:00:00Z') / 86400000);
const weekday = (d) => new Date(d + 'T12:00:00Z').getUTCDay();
const validDate = (d) => /^\d{4}-\d{2}-\d{2}$/.test(d || '') && !isNaN(Date.parse(d + 'T12:00:00Z'));
const cleanPhone = (p) => String(p || '').replace(/\D/g, '');
const normPhone = (p) => { let d = String(p || '').replace(/\D/g, ''); if (d.length > 11 && d.startsWith('55')) d = d.slice(2); return d; };
const cleanIg = (v) => { const x = String(v || '').trim().toLowerCase().replace(/^https?:\/\/(www\.)?instagram\.com\//, '').replace(/^@/, '').split(/[\/?\s]/)[0]; return /^[a-z0-9._]{1,30}$/.test(x) ? x : ''; };
const norm = (v) => String(v || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim().replace(/\s+/g, ' ');
const blocksFor = (d) => SCHEDULE[weekday(d)] || DEFAULT_BLOCKS;
const clip = (s, n) => String(s || '').replace(/[<>]/g, '').trim().slice(0, n);
const safeEq = (a, b) => { a = String(a); b = String(b); let r = a.length ^ b.length; for (let i = 0; i < Math.max(a.length, b.length); i++) r |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0); return r === 0; };

async function sign(env, text) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(env.SESSION_SECRET), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(text));
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
async function isAdmin(req, env) {
  const m = /(?:^|;\s*)adm=([^;]+)/.exec(req.headers.get('cookie') || '');
  if (!m || !env.SESSION_SECRET) return false;
  const [exp, sig] = m[1].split('.');
  if (!exp || Date.now() > +exp) return false;
  return safeEq(sig || '', await sign(env, exp));
}

// ====== AGENDA ======
async function closuresOn(env, date) {
  const { results } = await env.DB.prepare('SELECT start_min, end_min, reason FROM closures WHERE start_date<=?1 AND end_date>=?1').bind(date).all();
  return results;
}
const fullDay = (c, date) => { const b = blocksFor(date); return c.start_min <= b[0][0] && c.end_min >= b[b.length - 1][1]; };

function readContact(b) {
  if (!b.noWhatsapp) {
    const phone = normPhone(b.phone);
    if (phone.length < 10 || phone.length > 11) return { err: 'Informe um WhatsApp válido com DDD ou marque "Não tenho WhatsApp".' };
    return { phone, ig: '' };
  }
  const raw = String(b.instagram || '').trim();
  if (!raw) return { phone: '', ig: '' };
  const ig = cleanIg(raw);
  return ig ? { phone: '', ig } : { err: 'Instagram inválido. Use só o @ (ex.: @joao.silva).' };
}
async function countActive(env, name, phone, ig, today) {
  let q, args;
  if (phone) { q = "(phone=?1 OR phone='55'||?1)"; args = [phone]; }
  else if (ig) { q = 'instagram=?1'; args = [ig]; }
  else { q = "client_name=?1 AND phone='' AND instagram=''"; args = [name]; }
  const r = await env.DB.prepare(`SELECT COUNT(*) n FROM bookings WHERE ${q} AND status='active' AND date>=?2`).bind(...args, today).first();
  return r.n;
}
async function activeOn(env, date) {
  const { results } = await env.DB.prepare("SELECT start_min, end_min FROM bookings WHERE date=? AND status='active'").bind(date).all();
  return results;
}
function fitsBlock(date, start, end) { return blocksFor(date).some(([a, b]) => start >= a && end <= b); }

async function freeSlots(env, date, dur) {
  const busy = [...(await activeOn(env, date)), ...(await closuresOn(env, date))];
  const now = nowLocal();
  const out = [];
  for (const [a, b] of blocksFor(date))
    for (let s = a; s + dur <= b; s += STEP) {
      if (date === now.date && s < now.min + 10) continue;
      if (!busy.some((x) => s < x.end_min && s + dur > x.start_min)) out.push(s);
    }
  return out;
}

async function createBooking(env, { date, start, min, label, price, name, phone, instagram, source }) {
  const end = start + min;
  if (!fitsBlock(date, start, end)) return { error: 'Horário fora do expediente.', status: 400 };
  if ((await closuresOn(env, date)).some((c) => start < c.end_min && end > c.start_min)) return { error: 'Sem atendimento nesse horário (folga ou fechado).', status: 409 };
  // Inserção atômica: só grava se não houver sobreposição (evita dois clientes no mesmo horário)
  const r = await env.DB.prepare(
    `INSERT INTO bookings (date,start_min,end_min,label,price,client_name,phone,instagram,source)
     SELECT ?1,?2,?3,?4,?5,?6,?7,?8,?9
     WHERE NOT EXISTS (SELECT 1 FROM bookings WHERE date=?1 AND status='active' AND start_min < ?3 AND end_min > ?2)`
  ).bind(date, start, end, label, price, name, phone || '', instagram || '', source).run();
  if (!r.meta.changes) return { error: 'Esse horário acabou de ser ocupado. Escolha outro.', status: 409 };
  return { ok: true, id: r.meta.last_row_id, start, end };
}

async function findBookings(env, b) {
  const mode = ['wa', 'ig', 'none'].includes(b.mode) ? b.mode : 'wa';
  const full = norm(b.name), first = full.split(' ')[0];
  if (first.length < 2) return { error: 'Informe o nome usado no agendamento.' };
  const now = nowLocal();
  let q, arg;
  if (mode === 'wa') {
    arg = normPhone(b.phone);
    if (arg.length < 10 || arg.length > 11) return { error: 'Informe o WhatsApp usado no agendamento (com DDD).' };
    q = "(phone=?1 OR phone='55'||?1)";
  } else if (mode === 'ig') {
    arg = cleanIg(b.instagram);
    if (!arg) return { error: 'Informe o @ do Instagram usado no agendamento.' };
    q = 'instagram=?1';
  } else {
    // sem WhatsApp e sem Instagram: nome completo + dia marcado funcionam como "senha"
    if (full.split(' ').length < 2) return { error: 'Informe o nome completo, igual ao do agendamento.' };
    if (!validDate(b.date)) return { error: 'Informe o dia do agendamento.' };
    arg = b.date;
    q = "date=?1 AND phone='' AND instagram=''";
  }
  const { results } = await env.DB.prepare(`SELECT id,date,start_min,end_min,label,price,client_name FROM bookings WHERE ${q} AND status='active' AND date>=?2 ORDER BY date,start_min`).bind(arg, now.date).all();
  return { rows: results.filter((r) => (mode === 'none' ? norm(r.client_name) === full : norm(r.client_name).split(' ')[0] === first) && (r.date > now.date || r.end_min > now.min)) };
}

const hmStr = (m) => String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0');
// Bloqueio total do agendamento enquanto uma folga/pausa estiver em andamento (agora)
async function activeLock(env) {
  const now = nowLocal();
  const c = await env.DB.prepare('SELECT end_date,end_min,reason FROM closures WHERE start_date<=?1 AND end_date>=?1 AND start_min<=?2 AND end_min>?2 ORDER BY end_date DESC, end_min DESC LIMIT 1').bind(now.date, now.min).first();
  if (c) {
    const fd = c.end_date.slice(8) + '/' + c.end_date.slice(5, 7);
    const t = c.end_min >= 1440 ? `Estamos de folga até ${fd}.` : `Estamos em pausa até ${hmStr(c.end_min)}.`;
    return { message: `Agendamento indisponível no momento. ${t}${c.reason ? ' (' + c.reason + ')' : ''}` };
  }
  if (LOCK_DURING_BREAK) {
    const bl = blocksFor(now.date);
    for (let i = 0; i < bl.length - 1; i++)
      if (now.min >= bl[i][1] && now.min < bl[i + 1][0]) return { message: `Agendamento indisponível no momento. Estamos em intervalo até ${hmStr(bl[i + 1][0])}.` };
  }
  return null;
}

// ====== ROTAS ======
export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    const path = url.pathname;
    if (!path.startsWith('/api/')) return env.ASSETS.fetch(req);
    try {
      // ---------- Público ----------
      if (path === '/api/config' && req.method === 'GET') {
        const now = nowLocal();
        const { results: cl } = await env.DB.prepare('SELECT start_date,end_date,start_min,end_min,reason FROM closures WHERE end_date>=? ORDER BY start_date').bind(now.date).all();
        return json({
          lock: await activeLock(env), closures: cl, schedule: [0, 1, 2, 3, 4, 5, 6].map((i) => SCHEDULE[i] || DEFAULT_BLOCKS), instagram: env.INSTAGRAM || '', today: now.date, maxDays: MAX_DAYS, closedDays: CLOSED_DAYS, whatsapp: env.WHATSAPP,
          services: SERVICES.map((s) => ({ ...s, demand: demand(s.min) })),
        });
      }
      if (path === '/api/slots' && req.method === 'GET') {
        const date = url.searchParams.get('date');
        const sv = SERVICES.find((s) => s.id === url.searchParams.get('service'));
        const dur = sv ? sv.min : parseInt(url.searchParams.get('min'), 10);
        if (!validDate(date) || !(dur >= 10 && dur <= 240)) return json({ error: 'Dados inválidos.' }, 400);
        const now = nowLocal();
        if (CLOSED_DAYS.includes(weekday(date)) || date < now.date) return json({ slots: [] });
        const closed = (await closuresOn(env, date)).find((c) => fullDay(c, date));
        return json({ slots: closed ? [] : await freeSlots(env, date, dur), closed: closed ? closed.reason || 'Fechado' : null });
      }
      if (path === '/api/book' && req.method === 'POST') {
        const lk = await activeLock(env);
        if (lk) return json({ error: lk.message }, 423);
        const b = await req.json();
        const sv = SERVICES.find((s) => s.id === b.service && !s.whatsapp);
        const now = nowLocal();
        const name = clip(b.name, 60);
        const { phone, ig, err } = readContact(b);
        if (!sv || !validDate(b.date) || !Number.isInteger(b.start)) return json({ error: 'Dados inválidos.' }, 400);
        if (name.length < 2) return json({ error: 'Informe seu nome.' }, 400);
        if (err) return json({ error: err }, 400);
        if (b.date < now.date || dayNum(b.date) - dayNum(now.date) > MAX_DAYS || CLOSED_DAYS.includes(weekday(b.date))) return json({ error: 'Data indisponível.' }, 400);
        if (b.date === now.date && b.start < now.min) return json({ error: 'Esse horário já passou.' }, 400);
        if ((await countActive(env, name, phone, ig, now.date)) >= MAX_ACTIVE_PER_PHONE) return json({ error: 'Você já tem agendamentos em aberto. Para mais horários, chame no WhatsApp.' }, 429);
        const r = await createBooking(env, { date: b.date, start: b.start, min: sv.min, label: sv.name, price: sv.price, name, phone, instagram: ig, source: 'site' });
        return r.error ? json({ error: r.error }, r.status) : json(r);
      }

      if (path === '/api/lookup' && req.method === 'POST') {
        const r = await findBookings(env, await req.json());
        if (r.error) return json({ error: r.error }, 400);
        return json({ bookings: r.rows.map(({ id, date, start_min, end_min, label, price }) => ({ id, date, start_min, end_min, label, price })) });
      }
      if (path === '/api/cancel' && req.method === 'POST') {
        const b = await req.json();
        if (!Number.isInteger(b.id)) return json({ error: 'Dados inválidos.' }, 400);
        const r = await findBookings(env, b); // reconfere nome + contato antes de cancelar
        if (r.error) return json({ error: r.error }, 400);
        if (!r.rows.some((x) => x.id === b.id)) return json({ error: 'Agendamento não encontrado.' }, 404);
        await env.DB.prepare("UPDATE bookings SET status='cancelled' WHERE id=? AND status='active'").bind(b.id).run();
        return json({ ok: true });
      }

      // ---------- Barbeiro ----------
      if (path === '/api/admin/login' && req.method === 'POST') {
        const b = await req.json();
        if (!env.ADMIN_PASSWORD || !safeEq(b.password || '', env.ADMIN_PASSWORD)) return json({ error: 'Senha incorreta.' }, 401);
        const exp = String(Date.now() + 12 * 3600 * 1000);
        return json({ ok: true }, 200, { 'set-cookie': `adm=${exp}.${await sign(env, exp)}; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=43200` });
      }
      if (path === '/api/admin/logout') return json({ ok: true }, 200, { 'set-cookie': 'adm=; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=0' });
      if (path.startsWith('/api/admin/')) {
        if (!(await isAdmin(req, env))) return json({ error: 'Não autorizado.' }, 401);
        if (path === '/api/admin/day' && req.method === 'GET') {
          const date = url.searchParams.get('date');
          if (!validDate(date)) return json({ error: 'Data inválida.' }, 400);
          const { results } = await env.DB.prepare('SELECT * FROM bookings WHERE date=? ORDER BY start_min').bind(date).all();
          return json({ closures: await closuresOn(env, date), bookings: results, services: SERVICES.filter((s) => !s.whatsapp || true).map((s) => ({ id: s.id, name: s.name, price: s.price, min: s.min })), today: nowLocal().date });
        }
        if (path === '/api/admin/book' && req.method === 'POST') {
          const b = await req.json();
          const sv = SERVICES.find((s) => s.id === b.service);
          const min = sv ? sv.min : parseInt(b.min, 10);
          const label = sv ? sv.name : clip(b.label, 60);
          const price = b.price === '' || b.price == null ? (sv?.price ?? 0) : Number(b.price) || 0;
          if (!validDate(b.date) || !Number.isInteger(b.start) || !(min >= 10 && min <= 240) || !label) return json({ error: 'Dados inválidos.' }, 400);
          const r = await createBooking(env, { date: b.date, start: b.start, min, label, price, name: clip(b.name, 60) || 'Cliente', phone: normPhone(b.phone), instagram: cleanIg(b.instagram), source: 'barbeiro' });
          return r.error ? json({ error: r.error }, r.status) : json(r);
        }
        if (path === '/api/admin/closures' && req.method === 'GET') {
          const { results } = await env.DB.prepare('SELECT * FROM closures WHERE end_date>=? ORDER BY start_date').bind(nowLocal().date).all();
          return json({ closures: results });
        }
        if (path === '/api/admin/closure' && req.method === 'POST') {
          const b = await req.json();
          const from = b.allDay ? 0 : parseInt(b.from, 10), to = b.allDay ? 1440 : parseInt(b.to, 10);
          if (!validDate(b.start) || !validDate(b.end) || b.end < b.start || !(from >= 0 && to <= 1440 && from < to)) return json({ error: 'Confira as datas e os horários.' }, 400);
          await env.DB.prepare('INSERT INTO closures (start_date,end_date,start_min,end_min,reason) VALUES (?,?,?,?,?)').bind(b.start, b.end, from, to, clip(b.reason, 80)).run();
          const c = await env.DB.prepare("SELECT COUNT(*) n FROM bookings WHERE status='active' AND date BETWEEN ? AND ? AND start_min<? AND end_min>?").bind(b.start, b.end, to, from).first();
          return json({ ok: true, conflicts: c.n });
        }
        if (path === '/api/admin/closure/delete' && req.method === 'POST') {
          const b = await req.json();
          if (!Number.isInteger(b.id)) return json({ error: 'Dados inválidos.' }, 400);
          await env.DB.prepare('DELETE FROM closures WHERE id=?').bind(b.id).run();
          return json({ ok: true });
        }
        if (path === '/api/admin/delete' && req.method === 'POST') {
          const b = await req.json();
          if (!Number.isInteger(b.id)) return json({ error: 'Dados inválidos.' }, 400);
          await env.DB.prepare("DELETE FROM bookings WHERE id=? AND status<>'active'").bind(b.id).run();
          return json({ ok: true });
        }
        if (path === '/api/admin/status' && req.method === 'POST') {
          const b = await req.json();
          if (!['cancelled', 'noshow', 'active'].includes(b.status) || !Number.isInteger(b.id)) return json({ error: 'Dados inválidos.' }, 400);
          if (b.status === 'active') { // reativar só se o horário continuar livre
            const row = await env.DB.prepare('SELECT * FROM bookings WHERE id=?').bind(b.id).first();
            if (!row) return json({ error: 'Não encontrado.' }, 404);
            const o = await env.DB.prepare("SELECT 1 FROM bookings WHERE date=? AND status='active' AND id<>? AND start_min<? AND end_min>?").bind(row.date, b.id, row.end_min, row.start_min).first();
            if (o) return json({ error: 'Horário já foi ocupado por outro atendimento.' }, 409);
          }
          await env.DB.prepare('UPDATE bookings SET status=? WHERE id=?').bind(b.status, b.id).run();
          return json({ ok: true });
        }
      }
      return json({ error: 'Rota não encontrada.' }, 404);
    } catch (e) {
      return json({ error: 'Erro interno.' }, 500);
    }
  },
};
