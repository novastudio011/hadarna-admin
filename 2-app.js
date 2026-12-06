'use strict';
// حضرنا owner panel. No framework, no build step, no third party code.
// The database decides who may do what (row level security + admin-only functions).
// This file only shows what the database returns; hiding a button here protects nothing.
(function () {
  const CFG = window.ADMIN_CONFIG;
  const SKEY = 'hadarna_admin_session';
  const SUPKEY = 'hadarna_support_session';
  const root = document.getElementById('app');
  const S = { session: null, teachers: [], filter: '', chip: 'all', support: null, supView: { group: null, student: null } };

  // ---------- helpers ----------
  function h(tag, attrs, ...kids) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (k === 'class') el.className = v;
      else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
      else if (k === 'value') el.value = v;
      else if (k === 'checked') el.checked = !!v;
      else if (v !== false && v != null) el.setAttribute(k, v);
    }
    for (const kid of kids.flat(Infinity)) if (kid != null && kid !== false) el.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
    return el;
  }
  const nf = new Intl.NumberFormat('ar-EG');
  const num = (n) => (n == null ? '—' : nf.format(n));
  const fmt = (d) => (d ? new Date(d).toLocaleString('ar-EG', { dateStyle: 'medium', timeStyle: 'short' }) : '—');
  const fmtDay = (d) => (d ? new Date(d).toLocaleDateString('ar-EG', { dateStyle: 'medium' }) : '—');
  const ago = (d) => {
    if (!d) return 'لسه ما دخلش';
    const m = Math.round((Date.now() - new Date(d)) / 60000);
    if (m < 2) return 'دلوقتي';
    if (m < 60) return `من ${num(m)} دقيقة`;
    if (m < 1440) return `من ${num(Math.round(m / 60))} ساعة`;
    return `من ${num(Math.round(m / 1440))} يوم`;
  };
  const MONTHS = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];
  // Arabic date picker: three selects (day, month name, year). .value is YYYY-MM-DD.
  function dateField(initial) {
    const d0 = initial ? new Date(initial + 'T00:00:00') : new Date();
    const day = h('select', {}, Array.from({ length: 31 }, (_, i) => h('option', { value: i + 1 }, num(i + 1))));
    const mon = h('select', {}, MONTHS.map((m, i) => h('option', { value: i + 1 }, m)));
    const y0 = new Date().getFullYear();
    const yr = h('select', {}, Array.from({ length: 6 }, (_, i) => h('option', { value: y0 - 1 + i }, String(y0 - 1 + i).replace(/\d/g, (c) => '٠١٢٣٤٥٦٧٨٩'[c]))));
    day.value = d0.getDate(); mon.value = d0.getMonth() + 1; yr.value = d0.getFullYear();
    const box = h('div', { class: 'datef' }, day, mon, yr);
    Object.defineProperty(box, 'value', { get() {
      const dim = new Date(yr.value, mon.value, 0).getDate();
      return `${yr.value}-${String(mon.value).padStart(2, '0')}-${String(Math.min(day.value, dim)).padStart(2, '0')}`;
    } });
    return box;
  }
  const PILL = { active: 'مشترك', trial: 'تجربة', expired: 'منتهي', suspended: 'موقوف', pending: 'بانتظار الموافقة', approved: 'مقبول', rejected: 'مرفوض' };
  const pill = (k, t) => h('span', { class: 'pill p-' + k }, t || PILL[k] || k);
  const errText = (e) => (e.message === 'admin only' ? 'الحساب ده مش مالك النظام' : e.message);

  // ---------- API ----------
  async function http(path, opts, auth) {
    const headers = Object.assign({ apikey: CFG.key, 'Content-Type': 'application/json' }, opts.headers || {});
    if (auth) headers.Authorization = 'Bearer ' + S.session.access_token;
    const res = await fetch(CFG.url + path, Object.assign({}, opts, { headers }));
    const text = await res.text();
    let body = null;
    try { body = text ? JSON.parse(text) : null; } catch (_) { body = text; }
    if (!res.ok) {
      const err = new Error((body && (body.message || body.msg || body.error_description)) || 'request failed');
      err.status = res.status; throw err;
    }
    return body;
  }
  function saveSession(r) {
    S.session = { access_token: r.access_token, refresh_token: r.refresh_token, expires_at: r.expires_at || Math.floor(Date.now() / 1000) + (r.expires_in || 3600) };
    sessionStorage.setItem(SKEY, JSON.stringify(S.session));
  }
  async function fresh() {
    const s = S.session;
    if (s && s.expires_at && s.expires_at * 1000 - Date.now() < 60000) {
      saveSession(await http('/auth/v1/token?grant_type=refresh_token', { method: 'POST', body: JSON.stringify({ refresh_token: s.refresh_token }) }));
    }
  }
  async function rpc(name, args) { await fresh(); return http('/rest/v1/rpc/' + name, { method: 'POST', body: JSON.stringify(args || {}) }, true); }
  async function get(path) { await fresh(); return http('/rest/v1/' + path, { method: 'GET' }, true); }

  // ---------- routing ----------
  const route = () => (location.hash || '#/').slice(2).split('/');
  function go(path) { if (location.hash === '#/' + path) show(); else location.hash = '#/' + path; }
  window.addEventListener('hashchange', () => { if (S.session) show(); });

  function render(...nodes) { root.replaceChildren(...nodes); }

  // ---------- login ----------
  function loginScreen(msg) {
    const email = h('input', { type: 'email', autocomplete: 'username', required: true, dir: 'ltr' });
    const pass = h('input', { type: 'password', autocomplete: 'current-password', required: true, dir: 'ltr' });
    const err = h('div', { class: 'err' }, msg || '');
    render(h('div', { class: 'login' },
      h('div', { class: 'brand' }, h('b', {}, 'حضرنا'), h('small', {}, 'HADARNA')),
      h('p', { class: 'sub' }, 'لوحة المالك'),
      h('form', { class: 'card', onsubmit: async (ev) => {
        ev.preventDefault(); err.textContent = '';
        try {
          saveSession(await http('/auth/v1/token?grant_type=password', { method: 'POST', body: JSON.stringify({ email: email.value.trim(), password: pass.value }) }));
          await boot();
        } catch (e) { err.textContent = e.status === 400 ? 'الإيميل أو كلمة السر غلط' : e.message; }
      } },
      h('label', {}, 'الإيميل'), email, h('label', {}, 'كلمة السر'), pass, err,
      h('div', { style: 'margin-top:14px' }, h('button', { class: 'primary', type: 'submit', style: 'width:100%' }, 'دخول')))));
  }

  // ---------- shell ----------
  function shell(active, pendingCount, content) {
    const tabs = [['', 'الرئيسية'], ['teachers', 'المدرسين'], ['audit', 'السجل'], ['system', 'النظام']];
    return [
      h('header', {}, h('div', { class: 'bar' },
        h('div', { class: 'brand' }, h('b', {}, 'حضرنا'), h('small', {}, 'HADARNA')),
        h('nav', {}, tabs.map(([k, t]) => h('a', { href: '#/' + k, class: active === k ? 'on' : '' }, t,
          k === '' && pendingCount ? h('span', { class: 'dot' }, num(pendingCount)) : null))),
        h('button', { class: 'ghost sm', onclick: signOut }, 'خروج'))),
      h('main', {}, S.support ? supportBanner() : null, content),
    ];
  }

  async function show() {
    const r = route();
    let content, active = r[0];
    let pending = 0;
    try {
      S.teachers = await rpc('admin_list_teachers');
      pending = S.teachers.filter((t) => t.approval === 'pending').length;
      if (S.support && S.support.expires < Date.now()) clearSupport();
      if (r[0] === '') content = homeView(await rpc('admin_system_stats'));
      else if (r[0] === 'teachers') content = teachersView();
      else if (r[0] === 'teacher') { active = 'teachers'; content = await teacherView(r[1]); }
      else if (r[0] === 'support') { active = 'teachers'; content = await supportView(); }
      else if (r[0] === 'audit') content = await auditView();
      else if (r[0] === 'system') content = await systemView();
      else content = homeView(await rpc('admin_system_stats'));
    } catch (e) { content = h('div', { class: 'err' }, errText(e)); }
    render(...shell(active, pending, content));
  }

  // ---------- actions with confirm dialogs ----------
  function dialog(title, fields, submitLabel, onSubmit, kind) {
    const err = h('div', { class: 'err' });
    const d = h('dialog', {});
    const close = () => { d.close(); d.remove(); };
    d.append(h('form', { onsubmit: async (ev) => {
      ev.preventDefault(); err.textContent = '';
      try { await onSubmit(); close(); await show(); } catch (e) { err.textContent = errText(e); }
    } }, h('h3', { style: 'margin-bottom:6px' }, title), fields, err,
    h('div', { class: 'row', style: 'margin-top:16px' },
      h('button', { type: 'submit', class: kind || 'primary' }, submitLabel),
      h('button', { type: 'button', class: 'ghost', onclick: close }, 'إلغاء'))));
    document.body.append(d); d.showModal();
  }
  const field = (label, input) => h('div', {}, h('label', {}, label), input);

  function approveAction(t, approve) {
    const reason = h('textarea', { rows: 2 });
    if (approve) {
      return rpc('admin_set_approval', { p_teacher: t.id, p_approve: true }).then(show).catch((e) => alert(errText(e)));
    }
    dialog('رفض طلب ' + t.name, field('السبب', reason), 'رفض', () => rpc('admin_set_approval', { p_teacher: t.id, p_approve: false, p_reason: reason.value.trim() }), 'bad');
  }
  function suspendAction(t, suspend) {
    const reason = h('textarea', { rows: 2 });
    dialog(suspend ? 'إيقاف حساب ' + t.name : 'تفعيل حساب ' + t.name,
      [h('p', { class: 'sub' }, suspend ? 'الحساب هيتقفل ومفيش حاجة بتتمسح. صاحبه هيشوف إنه موقوف.' : 'الحساب هيرجع زي ما كان.'), field('السبب', reason)],
      suspend ? 'إيقاف' : 'تفعيل',
      () => rpc('admin_set_suspended', { p_teacher: t.id, p_suspended: suspend, p_reason: reason.value.trim() || null }).then((r) => {
        if (suspend && r && r.auth_ban_applied === false) alert('الحساب اتوقف وبياناته مقفولة، لكن منع تسجيل الدخول نفسه ماتطبّقش.');
      }), suspend ? 'bad' : 'good');
  }

  // ---------- home ----------
  function homeView(st) {
    const T = S.teachers;
    const pending = T.filter((t) => t.approval === 'pending');
    const subs = T.filter((t) => t.approval === 'approved' && t.subscription_state === 'active').length;
    const susp = T.filter((t) => t.account_status === 'suspended').length;
    return h('div', {},
      h('div', { class: 'grid4' },
        h('a', { class: 'big', href: '#/teachers' }, h('b', {}, num(T.length)), h('span', {}, 'مدرس على المنصة')),
        h('a', { class: 'big' + (pending.length ? ' hot' : ''), href: '#/teachers', onclick: () => { S.chip = 'pending'; } }, h('b', {}, num(pending.length)), h('span', {}, 'بانتظار موافقتك')),
        h('a', { class: 'big', href: '#/teachers', onclick: () => { S.chip = 'active'; } }, h('b', {}, num(subs)), h('span', {}, 'مشترك بيدفع')),
        h('a', { class: 'big', href: '#/teachers', onclick: () => { S.chip = 'suspended'; } }, h('b', {}, num(susp)), h('span', {}, 'موقوف'))),
      h('div', { class: 'card' }, h('h3', {}, 'طلبات التسجيل'),
        pending.length ? h('div', { class: 'list' }, pending.map((t) => h('div', { class: 'item' },
          h('div', { class: 'who' }, h('b', {}, t.name), h('span', { class: 'sub' }, [t.email, t.phone, 'سجّل ' + fmtDay(t.registered_at)].filter(Boolean).join(' · '))),
          h('button', { class: 'good', onclick: () => approveAction(t, true) }, 'قبول'),
          h('button', { class: 'bad', onclick: () => approveAction(t, false) }, 'رفض'))))
          : h('div', { class: 'empty' }, 'مفيش طلبات بتنتظر. كله تمام.')),
      h('div', { class: 'card' }, h('div', { class: 'row sp' }, h('h3', {}, 'على المنصة دلوقتي'), h('a', { href: '#/system' }, 'كل الأرقام')),
        h('div', { class: 'stats' }, [['الطلاب', st.students], ['المجموعات', st.groups], ['أولياء الأمور', st.guardians], ['سجلات الحضور', st.attendance_records], ['المدفوعات', st.payments]].map(([k, v]) => h('div', { class: 'stat' }, h('b', {}, num(v)), h('span', {}, k))))));
  }

  // ---------- teachers list ----------
  const CHIPS = [['all', 'الكل'], ['pending', 'بانتظار'], ['active', 'مشترك'], ['trial', 'تجربة'], ['expired', 'منتهي'], ['suspended', 'موقوف']];
  const matchChip = (t) => S.chip === 'all' ||
    (S.chip === 'pending' && t.approval === 'pending') ||
    (S.chip === 'suspended' && t.account_status === 'suspended') ||
    (['active', 'trial', 'expired'].includes(S.chip) && t.approval === 'approved' && t.subscription_state === S.chip);

  function teachersView() {
    const q = S.filter.trim().toLowerCase();
    const rows = S.teachers.filter((t) => matchChip(t) && (!q || (t.name || '').toLowerCase().includes(q) || (t.email || '').toLowerCase().includes(q)));
    const search = h('input', { class: 'search', placeholder: 'ابحث بالاسم أو الإيميل', value: S.filter });
    search.addEventListener('change', () => { S.filter = search.value; show(); });
    return h('div', {},
      h('div', { class: 'row sp', style: 'margin-bottom:14px' }, h('h2', {}, 'المدرسين'), search),
      h('div', { class: 'chips', style: 'margin-bottom:14px' }, CHIPS.map(([k, t]) => h('button', { class: 'chip' + (S.chip === k ? ' on' : ''), onclick: () => { S.chip = k; show(); } }, t))),
      h('div', { class: 'card' }, rows.length ? h('div', { class: 'list' }, rows.map(teacherItem)) : h('div', { class: 'empty' }, 'مفيش مدرسين بالشكل ده.')));
  }

  function statusPills(t) {
    if (t.approval !== 'approved') return pill(t.approval);
    if (t.account_status === 'suspended') return pill('suspended');
    return [pill(t.subscription_state), ' ', h('span', { class: 'sub' }, 'لحد ' + fmtDay(t.subscription_end))];
  }
  function teacherItem(t) {
    return h('div', { class: 'item click', onclick: () => go('teacher/' + t.id) },
      h('div', { class: 'who' }, h('b', {}, t.name), h('span', { class: 'sub' }, t.email || '—')),
      h('div', {}, statusPills(t)),
      h('div', { class: 'num' }, h('b', {}, num(t.student_count)), h('span', {}, 'طالب')),
      h('div', { class: 'num' }, h('b', {}, num(t.group_count)), h('span', {}, 'مجموعة')),
      h('div', { class: 'num', style: 'min-width:110px' }, h('b', {}, ago(t.last_activity_at)), h('span', {}, 'آخر استخدام')));
  }

  // ---------- teacher detail ----------
  async function teacherView(id) {
    const t = S.teachers.find((x) => x.id === id);
    if (!t) return h('div', { class: 'err' }, 'المدرس مش موجود');
    const [subs, log] = await Promise.all([
      rpc('admin_teacher_subscriptions', { p_teacher: id }),
      get('admin_audit_log?select=at,action,reason&teacher_id=eq.' + encodeURIComponent(id) + '&order=at.desc&limit=8'),
    ]);
    const suspended = t.account_status === 'suspended';
    const actions = h('div', { class: 'row' },
      t.approval === 'pending' ? [h('button', { class: 'good', onclick: () => approveAction(t, true) }, 'قبول المدرس'), h('button', { class: 'bad', onclick: () => approveAction(t, false) }, 'رفض')] : null,
      t.approval === 'rejected' ? h('button', { class: 'good', onclick: () => approveAction(t, true) }, 'قبول المدرس') : null,
      t.approval === 'approved' ? h('button', { class: suspended ? 'good' : 'bad', onclick: () => suspendAction(t, !suspended) }, suspended ? 'تفعيل الحساب' : 'إيقاف الحساب') : null);

    const plan = h('input', { value: t.plan || 'شهري' });
    const end = dateField(new Date(Date.now() + 30 * 864e5).toISOString().slice(0, 10));
    const st = h('select', {}, h('option', { value: 'active' }, 'مدفوع'), h('option', { value: 'cancelled' }, 'ملغي (ينتهي دلوقتي)'));
    const note = h('input', { placeholder: 'ملاحظة (اختياري)' });
    const subErr = h('div', { class: 'err' });
    const subForm = h('form', { onsubmit: async (ev) => {
      ev.preventDefault(); subErr.textContent = '';
      try { await rpc('admin_set_subscription', { p_teacher: id, p_plan: plan.value, p_period_end: end.value, p_status: st.value, p_reason: note.value || null }); await show(); }
      catch (e) { subErr.textContent = errText(e); }
    } },
    h('div', { class: 'kv' }, field('الباقة', plan), field('تاريخ نهاية الفترة', Object.assign(end, { required: true })), field('الحالة', st), field('ملاحظة', note)),
    subErr, h('button', { class: 'primary', type: 'submit' }, 'حفظ الاشتراك'));

    const reason = h('textarea', { rows: 2, class: 'short', placeholder: 'مثال: المدرس اتصل وبيقول إن الحضور اتسجل غلط' });
    const supErr = h('div', { class: 'err' });
    const supForm = h('form', { onsubmit: async (ev) => {
      ev.preventDefault(); supErr.textContent = '';
      try {
        const sid = await rpc('admin_start_support', { p_teacher: id, p_reason: reason.value.trim(), p_minutes: 30 });
        S.support = { id: sid, teacherId: id, name: t.name, expires: Date.now() + 30 * 60000 };
        sessionStorage.setItem(SUPKEY, JSON.stringify(S.support)); S.supView = { group: null, student: null };
        go('support');
      } catch (e) { supErr.textContent = e.message.includes('reason') ? 'اكتب السبب (10 حروف على الأقل)' : errText(e); }
    } }, field('سبب الدخول', reason), supErr, h('button', { class: 'primary', type: 'submit', disabled: t.approval !== 'approved' }, 'ادخل على حساب المدرس'));

    return h('div', {},
      h('a', { class: 'back', href: '#/teachers' }, '→ كل المدرسين'),
      h('div', { class: 'card' },
        h('div', { class: 'row sp' }, h('div', {}, h('h2', {}, t.name), h('div', { class: 'sub' }, [t.email, t.phone].filter(Boolean).join(' · '))), h('div', {}, statusPills(t))),
        h('div', { class: 'kv' },
          h('div', {}, h('span', {}, 'سجّل في'), h('b', {}, fmtDay(t.registered_at))),
          h('div', {}, h('span', {}, 'آخر استخدام'), h('b', {}, ago(t.last_activity_at))),
          h('div', {}, h('span', {}, 'الطلاب'), h('b', {}, num(t.student_count))),
          h('div', {}, h('span', {}, 'المجموعات'), h('b', {}, num(t.group_count)))),
        actions),
      t.approval === 'approved' ? h('div', { class: 'card' }, h('h3', {}, 'الاشتراك'),
        h('p', { class: 'sub' }, 'الحالة: ', pill(t.subscription_state), ' · ينتهي ' + fmtDay(t.subscription_end) + (t.plan ? ' · ' + t.plan : '')),
        subForm,
        subs.length ? h('div', { class: 'tw', style: 'margin-top:14px' }, h('table', {}, h('thead', {}, h('tr', {}, ['الباقة', 'الحالة', 'ينتهي', 'اتسجل'].map((x) => h('th', {}, x)))),
          h('tbody', {}, subs.map((s) => h('tr', {}, h('td', {}, s.plan), h('td', {}, s.status === 'active' ? 'مدفوع' : 'ملغي'), h('td', {}, fmtDay(s.period_end)), h('td', {}, fmt(s.created_at))))))) : null) : null,
      t.approval === 'approved' ? h('div', { class: 'card' }, h('h3', {}, 'الدخول لحساب المدرس (دعم)'),
        h('p', { class: 'sub' }, 'تقدر تشوف وتعدّل بيانات المدرس لمدة 30 دقيقة. السبب وكل تعديل (قبل وبعد) بيتسجّل في سجل مش بيتعدّل. بيانات الطلاب مش بتظهر برّه الجلسة دي.'), supForm) : null,
      h('div', { class: 'card' }, h('h3', {}, 'آخر العمليات على الحساب'),
        log.length ? h('div', { class: 'list' }, log.map((l) => h('div', { class: 'item' }, h('div', { class: 'who' }, h('b', {}, ACTIONS[l.action] || l.action), h('span', { class: 'sub' }, l.reason || '')), h('span', { class: 'sub' }, fmt(l.at))))) : h('div', { class: 'empty' }, 'لسه مفيش.')));
  }

  // ---------- support session ----------
  function clearSupport() { S.support = null; sessionStorage.removeItem(SUPKEY); S.supView = { group: null, student: null }; }
  function supportBanner() {
    return h('div', { class: 'banner' }, h('b', {}, 'جلسة دعم مفتوحة'), h('span', {}, `حساب ${S.support.name} · تنتهي ${fmt(S.support.expires)}`),
      h('span', { style: 'flex:1' }),
      route()[0] === 'support' ? null : h('button', { class: 'sm', onclick: () => go('support') }, 'فتح الجلسة'),
      h('button', { class: 'bad sm', onclick: endSupport }, 'إنهاء الجلسة'));
  }
  async function endSupport() {
    if (!S.support) return;
    try { await rpc('admin_end_support', { p_session: S.support.id }); } catch (_) { /* it ends by expiry anyway */ }
    const id = S.support.teacherId; clearSupport(); go('teacher/' + id); show();
  }

  const noteField = () => h('input', { placeholder: 'سبب التعديل (اختياري)' });

  async function supportView() {
    if (!S.support) return h('div', { class: 'card' }, h('div', { class: 'empty' }, 'مفيش جلسة دعم مفتوحة. افتح مدرس وابدأ جلسة.'));
    const sid = S.support.id;
    const groups = await rpc('admin_support_groups', { p_session: sid });
    const parts = [h('h2', { style: 'margin-bottom:14px' }, 'حساب ' + S.support.name)];

    parts.push(h('div', { class: 'card' }, h('h3', {}, 'المجموعات'), groups.length ? h('div', { class: 'list' }, groups.map((g) => h('div', { class: 'item' },
      h('div', { class: 'who' }, h('b', {}, g.name), h('span', { class: 'sub' }, [g.grade, g.subject, g.schedule].filter(Boolean).join(' · '))),
      h('div', { class: 'num' }, h('b', {}, num(g.student_count)), h('span', {}, 'طالب')),
      h('div', { class: 'num' }, h('b', {}, num(g.monthly_fee)), h('span', {}, 'الاشتراك')),
      h('button', { class: 'sm', onclick: () => { S.supView = { group: g.id, student: null }; show(); } }, 'الطلاب'),
      h('button', { class: 'sm ghost', onclick: () => editGroup(g) }, 'تعديل')))) : h('div', { class: 'empty' }, 'مفيش مجموعات.')));

    if (S.supView.group) {
      const g = groups.find((x) => x.id === S.supView.group);
      const students = await rpc('admin_support_students', { p_session: sid, p_group: S.supView.group });
      parts.push(h('div', { class: 'card' }, h('h3', {}, 'طلاب ' + (g ? g.name : '')),
        h('div', { class: 'tw' }, h('table', {}, h('thead', {}, h('tr', {}, ['الاسم', 'الموبايل', 'نشط', 'ولي الأمر', 'حضور', 'غياب', ''].map((x) => h('th', {}, x)))),
          h('tbody', {}, students.map((s) => h('tr', {}, h('td', {}, s.name), h('td', { dir: 'ltr', style: 'text-align:right' }, s.phone || '—'), h('td', {}, s.active ? 'نعم' : 'لا'),
            h('td', {}, s.guardian_linked ? 'مربوط' : '—'), h('td', {}, num(s.present_count)), h('td', {}, num(s.absent_count)),
            h('td', {}, h('button', { class: 'sm', onclick: () => { S.supView.student = s; show(); } }, 'فتح')))))))));
    }

    if (S.supView.student) {
      const s = S.supView.student;
      const [att, pays] = await Promise.all([
        rpc('admin_support_attendance', { p_session: sid, p_student: s.id, p_limit: 30 }),
        rpc('admin_support_payments', { p_session: sid, p_student: s.id }),
      ]);
      parts.push(h('div', { class: 'card' },
        h('div', { class: 'row sp' }, h('h3', {}, s.name), h('div', { class: 'row' }, h('button', { class: 'sm', onclick: () => editStudent(s) }, 'تعديل بيانات الطالب'), h('button', { class: 'sm ghost', onclick: () => { S.supView.student = null; show(); } }, 'إغلاق'))),
        h('div', { class: 'row sp', style: 'margin-top:16px' }, h('h3', {}, 'الحضور (آخر 30)'), h('button', { class: 'sm', onclick: () => editAttendance(s, null) }, 'تسجيل أو تصحيح يوم')),
        att.length ? h('div', { class: 'chips', style: 'margin-top:8px' }, att.map((a) => h('button', { class: 'chip', onclick: () => editAttendance(s, String(a.session_date).slice(0, 10)) }, `${String(a.session_date).slice(0, 10)} · ${a.status === 'present' ? 'حاضر' : 'غايب'}`))) : h('div', { class: 'empty' }, 'مفيش حضور مسجّل.'),
        h('div', { class: 'row sp', style: 'margin-top:16px' }, h('h3', {}, 'المدفوعات'), h('button', { class: 'sm', onclick: () => addPayment(s) }, 'إضافة دفعة')),
        pays.length ? h('div', { class: 'tw' }, h('table', {}, h('thead', {}, h('tr', {}, ['الشهر', 'المبلغ', 'المصدر', 'ملاحظة', ''].map((x) => h('th', {}, x)))),
          h('tbody', {}, pays.map((p) => h('tr', {}, h('td', {}, String(p.month).slice(0, 7)), h('td', {}, num(p.amount)), h('td', {}, p.source), h('td', {}, p.note || '—'),
            h('td', {}, h('div', { class: 'row' }, h('button', { class: 'sm', onclick: () => editPayment(p) }, 'تعديل'), h('button', { class: 'sm bad', onclick: () => deletePayment(p) }, 'حذف'))))))))
          : h('div', { class: 'empty' }, 'مفيش مدفوعات.')));
    }

    const changes = await rpc('admin_support_changes', { p_session: sid });
    parts.push(h('div', { class: 'card' }, h('h3', {}, 'سجل التعديلات على الحساب ده'),
      changes.length ? h('div', { class: 'list' }, changes.map((c) => h('div', { class: 'item' },
        h('div', { class: 'who' }, h('b', {}, ACTIONS[c.action] || c.action), h('span', { class: 'sub' }, [c.reason, fmt(c.at)].filter(Boolean).join(' · ')), diffBox(c.change)))))
        : h('div', { class: 'empty' }, 'لسه مفيش تعديلات.')));
    return h('div', {}, parts);
  }

  function diffBox(ch) {
    if (!ch) return null;
    const b = ch.before || {}, a = ch.after || {};
    const keys = Array.from(new Set([...Object.keys(b), ...Object.keys(a)]));
    const show1 = (v) => (v == null ? '—' : String(v));
    return h('div', { class: 'diff', style: 'margin-top:6px' }, h('span', { class: 'h' }, ''), h('span', { class: 'h' }, 'قبل'), h('span', { class: 'h' }, 'بعد'),
      keys.map((k) => [h('span', { class: 'h' }, FIELD[k] || k), h('span', { class: 'old' }, show1(b[k])), h('span', { class: 'new' }, show1(a[k]))]));
  }
  const FIELD = { name: 'الاسم', phone: 'الموبايل', gender: 'النوع', active: 'نشط', group_id: 'المجموعة', grade: 'الصف', subject: 'المادة', schedule: 'الميعاد', monthly_fee: 'الاشتراك', amount: 'المبلغ', paid_at: 'تاريخ الدفع', note: 'ملاحظة', source: 'المصدر', month: 'الشهر', status: 'الحالة' };

  function edit(table, id, current, inputs, label, parse) {
    const note = noteField();
    const nodes = Object.entries(inputs).map(([k, [lab, el]]) => field(lab, el));
    dialog(label, [...nodes, field('سبب التعديل', note)], 'حفظ التعديل', async () => {
      const changes = {};
      for (const [k, [, el]] of Object.entries(inputs)) {
        const v = el.type === 'checkbox' ? el.checked : (parse && parse[k] ? parse[k](el.value) : el.value);
        if (String(v) !== String(current[k] == null ? '' : current[k])) changes[k] = v;
      }
      if (!Object.keys(changes).length) throw new Error('ما غيرتش حاجة');
      await rpc('admin_support_edit', { p_session: S.support.id, p_table: table, p_id: id, p_changes: changes, p_note: note.value.trim() || null });
      if (table === 'students' && S.supView.student && S.supView.student.id === id) Object.assign(S.supView.student, changes);
    });
  }
  function editStudent(s) {
    const gender = h('select', {}, h('option', { value: 'male' }, 'ذكر'), h('option', { value: 'female' }, 'أنثى'));
    gender.value = s.gender;
    edit('students', s.id, s, { name: ['الاسم', h('input', { value: s.name })], phone: ['الموبايل', h('input', { value: s.phone || '', dir: 'ltr' })], gender: ['النوع', gender],
      active: ['نشط', h('input', { type: 'checkbox', checked: s.active, style: 'width:auto' })] }, 'تعديل ' + s.name);
  }
  function editGroup(g) {
    edit('groups', g.id, g, { name: ['الاسم', h('input', { value: g.name })], grade: ['الصف', h('input', { value: g.grade })], subject: ['المادة', h('input', { value: g.subject })],
      schedule: ['الميعاد', h('input', { value: g.schedule || '' })], monthly_fee: ['الاشتراك الشهري', h('input', { type: 'number', min: 0, step: '0.01', value: g.monthly_fee })] }, 'تعديل ' + g.name);
  }
  function editPayment(p) {
    edit('payments', p.id, p, { amount: ['المبلغ', h('input', { type: 'number', min: 0, step: '0.01', value: p.amount })], note: ['ملاحظة', h('input', { value: p.note || '' })] }, 'تعديل دفعة ' + String(p.month).slice(0, 7));
  }
  function addPayment(s) {
    const month = h('input', { type: 'month', required: true, value: new Date().toISOString().slice(0, 7) });
    const amount = h('input', { type: 'number', min: 0, step: '0.01', required: true });
    const note = noteField();
    dialog('إضافة دفعة لـ ' + s.name, [field('الشهر', month), field('المبلغ', amount), field('سبب الإضافة', note)], 'إضافة',
      () => rpc('admin_support_add_payment', { p_session: S.support.id, p_student: s.id, p_month: month.value + '-01', p_amount: Number(amount.value), p_note: note.value.trim() || null }));
  }
  function deletePayment(p) {
    const note = h('input', { required: true, placeholder: 'السبب (مطلوب)' });
    dialog('حذف دفعة ' + String(p.month).slice(0, 7), [h('p', { class: 'sub' }, 'المبلغ ' + num(p.amount) + '. بيتسجّل في السجل بقيمه قبل الحذف.'), field('السبب', note)], 'حذف الدفعة',
      () => rpc('admin_support_delete_payment', { p_session: S.support.id, p_payment: p.id, p_note: note.value.trim() }), 'bad');
  }
  function editAttendance(s, date) {
    const d = dateField(date || new Date().toISOString().slice(0, 10));
    const st = h('select', {}, h('option', { value: 'present' }, 'حاضر'), h('option', { value: 'absent' }, 'غايب'), h('option', { value: '' }, 'مسح التسجيل'));
    const note = noteField();
    dialog('حضور ' + s.name, [h('p', { class: 'sub' }, 'التصحيح مابيبعتش إشعار لولي الأمر.'), field('اليوم', d), field('الحالة', st), field('سبب التعديل', note)], 'حفظ',
      () => rpc('admin_support_set_attendance', { p_session: S.support.id, p_student: s.id, p_date: d.value, p_status: st.value || null, p_note: note.value.trim() || null }));
  }

  // ---------- audit ----------
  const ACTIONS = { suspend: 'إيقاف حساب', activate: 'تفعيل حساب', approve: 'قبول مدرس', reject: 'رفض مدرس', set_subscription: 'تعديل اشتراك', set_trial_end: 'تعديل التجربة',
    support_start: 'بدء جلسة دعم', support_end: 'إنهاء جلسة دعم', support_view_groups: 'عرض المجموعات', support_view_students: 'عرض الطلاب', support_view_payments: 'عرض المدفوعات',
    support_view_attendance: 'عرض الحضور', support_edit_students: 'تعديل طالب', support_edit_groups: 'تعديل مجموعة', support_edit_payments: 'تعديل دفعة', support_edit_attendance: 'تعديل حضور',
    support_add_payment: 'إضافة دفعة', support_delete_payment: 'حذف دفعة' };
  async function auditView() {
    const rows = await get('admin_audit_log?select=at,action,teacher_name,reason&order=at.desc&limit=200');
    return h('div', {}, h('h2', { style: 'margin-bottom:6px' }, 'سجل المراجعة'), h('p', { class: 'sub' }, 'كل حاجة بتعملها هنا بتتسجل. السجل للقراءة بس، وقاعدة البيانات نفسها بتمنع التعديل أو الحذف.'),
      h('div', { class: 'card' }, rows.length ? h('div', { class: 'list' }, rows.map((r) => h('div', { class: 'item' },
        h('div', { class: 'who' }, h('b', {}, ACTIONS[r.action] || r.action), h('span', { class: 'sub' }, [r.teacher_name, r.reason].filter(Boolean).join(' · '))),
        h('span', { class: 'sub' }, fmt(r.at))))) : h('div', { class: 'empty' }, 'مفيش حاجة لسه.')));
  }

  // ---------- system totals ----------
  async function systemView() {
    const s = await rpc('admin_system_stats');
    const items = [['المدرسين', s.teachers], ['بانتظار الموافقة', s.teachers_pending], ['موقوفين', s.teachers_suspended], ['مشتركين', s.subscriptions_active], ['في التجربة', s.subscriptions_trial], ['اشتراك منتهي', s.subscriptions_expired],
      ['الطلاب', s.students], ['المجموعات', s.groups], ['المساعدين', s.assistants], ['أولياء الأمور', s.guardians], ['مربوطين بالتطبيق', s.guardians_linked],
      ['الحصص', s.sessions], ['سجلات الحضور', s.attendance_records], ['الامتحانات', s.exams], ['الدرجات', s.grades], ['المدفوعات', s.payments], ['الإشعارات', s.notifications], ['إشعارات فشلت', s.notifications_failed],
      ['حجم قاعدة البيانات (MB)', s.database_bytes == null ? '—' : (s.database_bytes / 1048576).toFixed(1)]];
    return h('div', {}, h('h2', { style: 'margin-bottom:14px' }, 'النظام'), h('div', { class: 'card' }, h('div', { class: 'stats' }, items.map(([k, v]) => h('div', { class: 'stat' }, h('b', {}, typeof v === 'string' ? v : num(v)), h('span', {}, k))))));
  }

  // ---------- session ----------
  function signOut() { sessionStorage.removeItem(SKEY); clearSupport(); S.session = null; loginScreen(); }
  async function boot() {
    try {
      if (!S.session) { const raw = sessionStorage.getItem(SKEY); if (raw) S.session = JSON.parse(raw); }
      if (!S.session) return loginScreen();
      if ((await rpc('is_platform_admin')) !== true) { signOut(); return loginScreen('الحساب ده مش مالك النظام.'); }
      try { const sup = JSON.parse(sessionStorage.getItem(SUPKEY) || 'null'); if (sup && sup.expires > Date.now()) S.support = sup; } catch (_) { /* ignore */ }
      await show();
    } catch (e) { sessionStorage.removeItem(SKEY); S.session = null; loginScreen(e.message); }
  }
  boot();
})();
