firebase.initializeApp({
  apiKey: "AIzaSyDbYTej14b0XgVyRmmIXiLSNueT7WSq__Q",
  authDomain: "zix-note.firebaseapp.com",
  projectId: "zix-note",
  storageBucket: "zix-note.firebasestorage.app",
  messagingSenderId: "529766143124",
  appId: "1:529766143124:web:961ba93317b52c0b1d5081"
});
const auth = firebase.auth(), db = firebase.firestore();
let me = null, pairs = [], stopPairs = null, stopChat = null, chatId = null, lastSync = '';

document.head.insertAdjacentHTML('beforeend', `<style>
#social { width:100%; max-width:460px; background:#1f2937; color:#fff; border-radius:16px; padding:16px; font-size:14px; }
#social button { padding:7px 10px; margin-left:4px; }
#social .item { display:flex; align-items:center; gap:4px; padding:6px 0; border-bottom:1px solid #374151; }
#social .item span { flex:1; overflow-wrap:anywhere; }
#social h3 { margin-top:14px; }
#social .item small.live { display:block; color:#34d399; font-weight:700; }
#social label { display:flex; gap:8px; align-items:center; margin:10px 0; }
#social label input { width:auto; flex:none; }
#msgs { max-height:260px; overflow-y:auto; margin-bottom:8px; }
#msgs p { padding:6px 10px; margin:4px 0; background:#374151; border-radius:8px; overflow-wrap:anywhere; }
#msgs p.mine { background:#0f766e; text-align:right; }
</style>`);
document.querySelector('.controls').insertAdjacentHTML('afterend', `<div id="social">
  <button class="wide green" id="login">Google দিয়ে লগইন করুন</button>
  <div id="inside" hidden>
    <div class="item"><span id="who"></span><button class="gray" id="logout">লগআউট</button></div>
    <label><input type="checkbox" id="share">বন্ধুদের আমার পড়ার স্ট্যাটাস দেখাও</label>
    <button class="wide green" id="notify">🔔 নোটিফিকেশন চালু করুন</button>
    <h3>বন্ধু যোগ করুন</h3>
    <button class="wide orange" id="copy">আমার ইনভাইট কোড কপি করুন</button>
    <div class="row"><input id="code" placeholder="বন্ধুর কোড"><button class="green" id="send">অনুরোধ</button></div>
    <div id="friends"></div>
    <h3>সাপ্তাহিক লিডারবোর্ড</h3>
    <div id="board"></div>
    <div id="chat" hidden>
      <h3 id="chatName"></h3>
      <div id="msgs"></div>
      <div class="row"><input id="msg" maxlength="500" placeholder="মেসেজ লিখুন"><button class="green" id="sendMsg">পাঠান</button></div>
    </div>
  </div>
</div>`);

const pairId = (a, b) => a < b ? `${a}_${b}` : `${b}_${a}`;
const myName = () => (data.name || me.displayName || 'Student').slice(0, 40);
const other = p => p.members.find(u => u !== me.uid);
const fail = e => { console.error(e); alert('কাজটি করা যায়নি: ' + e.code); };

// সপ্তাহ শুরু হয় শনিবার
function weekStart() {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() - (d.getDay() + 1) % 7);
  return d;
}

async function sync() {
  if (!me) return;
  const week = dayKey(weekStart());
  const seconds = Object.entries(data.days).filter(([k]) => k >= week)
    .reduce((a, [, list]) => a + list.reduce((b, s) => b + s.sec, 0), 0);
  const r = data.share !== false && data.running;
  const studying = r ? { subject: String(r.subject || '').slice(0, 60), start: r.start } : null;
  const profile = { name: myName(), level: data.level, week, seconds, studying };
  // Active দেখাতে আর বন্ধু সাজেশনের জন্য
  if (data.share !== false) {
    if (!document.hidden) profile.seen = Math.floor(Date.now() / 60000);
    profile.friends = pairs.filter(p => p.status === 'accepted').slice(0, 50).map(p => ({ id: other(p), name: p.names[other(p)] || 'Student' }));
  }
  if (JSON.stringify(profile) !== lastSync) {
    await db.doc(`users/${me.uid}`).set(profile);
    lastSync = JSON.stringify(profile);
  }
}

// বন্ধুদের ডাটা সরাসরি (লাইভ) শোনা হয়
const users = {}, watching = {};
const isLive = u => u.studying && Date.now() - u.studying.start < 12 * 3600000;

function notify(u) {
  const text = `${u.name} পড়তে বসেছে 📚 ${u.studying.subject}`;
  if ('Notification' in window && Notification.permission === 'granted')
    navigator.serviceWorker.ready.then(r => r.showNotification('Zix Note', { body: text, icon: 'icon-192-v2.png' }));
}

function unwatch(id) {
  watching[id]();
  delete watching[id];
  delete users[id];
}

function watch() {
  if (!me) return;
  const ids = [me.uid, ...pairs.filter(p => p.status === 'accepted').map(other)];
  Object.keys(watching).filter(id => !ids.includes(id)).forEach(unwatch);
  ids.filter(id => !watching[id]).forEach(id => {
    watching[id] = db.doc(`users/${id}`).onSnapshot(d => {
      if (!d.exists) return;
      const old = users[id], u = d.data();
      users[id] = u;
      // নতুন করে টাইমার চালু হলেই শুধু নোটিফিকেশন
      if (id !== me.uid && old && isLive(u) && old.studying?.start !== u.studying.start
          && Date.now() - u.studying.start < 180000) notify(u);
      board();
    }, console.error);
  });
  board();
}

function board() {
  const week = dayKey(weekStart());
  $('board').innerHTML = Object.entries(users)
    .map(([id, u]) => ({ ...u, id, seconds: u.week === week ? u.seconds : 0 }))
    .sort((a, b) => !!isLive(b) - !!isLive(a) || b.seconds - a.seconds)
    .map((u, i) => `<div class="item"><span>${i + 1}. ${esc(u.name)} (${esc(u.level)})${isLive(u)
      ? `<small class="live">🟢 পড়ছে: ${esc(u.studying.subject)} (${duration(Math.max(0, Math.floor((Date.now() - u.studying.start) / 1000)))})</small>`
      : ''}</span><b>${duration(u.seconds)}</b></div>`).join('');
}

function showFriends() {
  $('friends').innerHTML = pairs.map(p => {
    const u = other(p), name = esc(p.names[u] || 'নতুন অনুরোধ');
    const b = (act, text, color) => `<button class="${color}" data-act="${act}" data-id="${p.id}">${text}</button>`;
    let buttons = '';
    if (p.status === 'accepted') buttons = b('chat', 'মেসেজ', 'green') + b('report', 'রিপোর্ট', 'orange') + b('block', 'ব্লক', 'red');
    else if (p.status === 'pending' && p.to === me.uid) buttons = b('accept', 'গ্রহণ', 'green') + b('remove', 'বাতিল', 'gray') + b('block', 'ব্লক', 'red');
    else if (p.status === 'pending') buttons = '<small>অপেক্ষায়</small>';
    else if (p.by === me.uid) buttons = b('remove', 'আনব্লক', 'gray');
    else return '';
    return `<div class="item"><span>${name}</span>${buttons}</div>`;
  }).join('');
  if (chatId && !pairs.some(p => p.id === chatId && p.status === 'accepted')) closeChat();
}

function closeChat() {
  if (stopChat) stopChat();
  stopChat = chatId = null;
  $('chat').hidden = true;
}

function openChat(p) {
  closeChat();
  chatId = p.id;
  $('chat').hidden = false;
  $('chatName').textContent = p.names[other(p)] || 'বন্ধু';
  stopChat = db.collection(`pairs/${p.id}/messages`).orderBy('at').limitToLast(50).onSnapshot(s => {
    $('msgs').innerHTML = s.docs.map(d => `<p class="${d.data().from === me.uid ? 'mine' : ''}">${esc(d.data().text)}</p>`).join('');
    $('msgs').scrollTop = $('msgs').scrollHeight;
  }, fail);
}

$('friends').onclick = async e => {
  const { act, id } = e.target.dataset;
  const p = pairs.find(x => x.id === id);
  if (!p) return;
  const ref = db.doc(`pairs/${id}`);
  try {
    if (act === 'chat') openChat(p);
    if (act === 'accept') await ref.update({ status: 'accepted', [`names.${me.uid}`]: myName() });
    if (act === 'remove') await ref.delete();
    if (act === 'block' && confirm('ব্লক করবেন?')) await ref.update({ status: 'blocked', by: me.uid });
    if (act === 'report') {
      const reason = prompt('কী সমস্যা হয়েছে লিখুন:');
      if (!reason) return;
      await db.collection('reports').add({ by: me.uid, about: other(p), reason: reason.slice(0, 500), at: new Date() });
      await ref.update({ status: 'blocked', by: me.uid });
      alert('রিপোর্ট জমা হয়েছে এবং ব্লক করা হয়েছে।');
    }
  } catch (err) { fail(err); }
};

$('send').onclick = async () => {
  const to = $('code').value.trim();
  if (!to || to === me.uid || to.includes('/')) return alert('বন্ধুর সঠিক কোড দিন।');
  const id = pairId(me.uid, to);
  if (pairs.some(p => p.id === id)) return alert('আগেই যোগ বা অনুরোধ করা আছে।');
  try {
    await db.doc(`pairs/${id}`).set({ members: [me.uid, to].sort(), from: me.uid, to, status: 'pending', names: { [me.uid]: myName() } });
    $('code').value = '';
  } catch (e) { fail(e); }
};

$('sendMsg').onclick = async () => {
  const text = $('msg').value.trim();
  if (!text || !chatId) return;
  $('msg').value = '';
  db.collection(`pairs/${chatId}/messages`).add({ from: me.uid, text, at: firebase.firestore.FieldValue.serverTimestamp() }).catch(fail);
};

$('copy').onclick = () => navigator.clipboard.writeText(me.uid)
  .then(() => alert('কোড কপি হয়েছে, বন্ধুকে পাঠান।'), () => prompt('আপনার কোড:', me.uid));
$('login').onclick = () => auth.signInWithPopup(new firebase.auth.GoogleAuthProvider()).catch(fail);
$('logout').onclick = () => auth.signOut();

auth.onAuthStateChanged(async user => {
  me = user;
  if (stopPairs) stopPairs();
  closeChat();
  pairs = []; lastSync = '';
  Object.keys(watching).forEach(unwatch);
  $('board').innerHTML = '';
  $('login').hidden = !!user;
  $('inside').hidden = !user;
  if (!user) return;
  $('who').textContent = myName();
  try { await sync(); } catch (e) { fail(e); }
  stopPairs = db.collection('pairs').where('members', 'array-contains', user.uid).onSnapshot(s => {
    pairs = s.docs.map(d => ({ id: d.id, ...d.data() }));
    showFriends();
    watch();
  }, fail);
});

$('share').checked = data.share !== false;
$('share').onchange = e => { data.share = e.target.checked; save(); sync().catch(fail); };
$('notify').onclick = async () => {
  if (!('Notification' in window)) return alert('এই ব্রাউজারে নোটিফিকেশন চলে না।');
  const ok = await Notification.requestPermission() === 'granted';
  alert(ok ? 'নোটিফিকেশন চালু হয়েছে।' : 'ব্রাউজার সেটিংস থেকে নোটিফিকেশনের অনুমতি দিন।');
};

// টাইমার চালু বা বন্ধ হলে সাথে সাথে পাঠায় (বদল না হলে কিছু লেখে না)
setInterval(() => sync().catch(console.error), 3000);
setInterval(board, 30000);

/* ===== অ্যাকাউন্ট অনুযায়ী অনলাইনে ডাটা রাখা ===== */
const PHOTO_KEY = 'zixNotePhoto', OWNER_KEY = 'zixNoteOwner', BASE_KEY = 'zixNoteSynced';
let cloudRef = null, stopCloud = null, ready = false, leaving = false;

const pack = () => JSON.stringify({ data: JSON.stringify(data), photo: localStorage.getItem(PHOTO_KEY) || '' });

// দুই ফোনেই বদল হলে পড়ার সেশনগুলো একসাথে রাখা হয়
function merge(cloud, local) {
  const a = JSON.parse(cloud.data), b = JSON.parse(local.data);
  const out = { ...b, ...a, days: { ...a.days }, todos: { ...b.todos, ...a.todos } };
  for (const [day, list] of Object.entries(b.days || {})) {
    const all = new Map([...list, ...(out.days[day] || [])].map(s => [s.start, s]));
    out.days[day] = [...all.values()].sort((x, y) => x.start - y.start);
  }
  return { data: JSON.stringify(out), photo: cloud.photo || local.photo };
}

function apply(packed) {
  const p = JSON.parse(packed);
  leaving = true;
  localStorage.setItem(KEY, p.data);
  if (p.photo) localStorage.setItem(PHOTO_KEY, p.photo);
  else localStorage.removeItem(PHOTO_KEY);
  location.reload();
}

async function push() {
  if (!cloudRef || !ready || leaving) return;
  const now = pack();
  if (now === localStorage.getItem(BASE_KEY)) return;
  await cloudRef.set(JSON.parse(now));
  localStorage.setItem(BASE_KEY, now);
}

function startCloud(user) {
  if (stopCloud) stopCloud();
  stopCloud = cloudRef = null;
  ready = false;
  if (!user) return;
  cloudRef = db.doc(`private/${user.uid}`);
  stopCloud = cloudRef.onSnapshot({ includeMetadataChanges: true }, snap => {
    // সার্ভারের আসল উত্তর না আসা পর্যন্ত কিছু বদলানো হয় না
    if (leaving || snap.metadata.fromCache || snap.metadata.hasPendingWrites) return;
    const owner = localStorage.getItem(OWNER_KEY);
    const sameUser = !owner || owner === user.uid;
    localStorage.setItem(OWNER_KEY, user.uid);
    if (!sameUser) localStorage.removeItem(BASE_KEY);
    const local = pack(), base = localStorage.getItem(BASE_KEY);
    if (!snap.exists) {
      // এই অ্যাকাউন্টে প্রথমবার: ফোনের ডাটাই অনলাইনে যাবে
      if (!sameUser) return clearDevice();
      ready = true;
      localStorage.removeItem(BASE_KEY);
      return push().catch(fail);
    }
    const d = snap.data();
    const cloud = JSON.stringify({ data: d.data, photo: d.photo || '' });
    if (cloud === local) { localStorage.setItem(BASE_KEY, cloud); ready = true; return; }
    if (cloud === base) { ready = true; return push().catch(fail); }
    // নতুন ফোন বা অন্য অ্যাকাউন্ট হলে অনলাইনেরটা বসবে
    const untouched = local === base || !sameUser || !Object.values(data.days).some(l => l.length);
    const next = untouched ? cloud : JSON.stringify(merge(d, JSON.parse(local)));
    localStorage.setItem(BASE_KEY, cloud);
    apply(next);
  }, fail);
}

function clearDevice() {
  leaving = true;
  [KEY, PHOTO_KEY, OWNER_KEY, BASE_KEY].forEach(k => localStorage.removeItem(k));
  location.reload();
}

$('logout').onclick = async () => {
  if (!confirm('লগআউট করলে এই ফোন থেকে প্রোফাইল ও পড়ার হিসাব মুছে যাবে। আবার লগইন করলে ফিরে আসবে। চালিয়ে যাবেন?')) return;
  try {
    if (!ready || !navigator.onLine) throw 0;
    // অনলাইনে সেভ নিশ্চিত না হলে কিছু মোছা হয় না
    await Promise.race([push(), new Promise((_, no) => setTimeout(no, 15000))]);
    await auth.signOut();
    clearDevice();
  } catch (e) {
    console.error(e);
    alert('অনলাইনে সেভ নিশ্চিত করা যায়নি, তাই লগআউট করা হয়নি। ইন্টারনেট দেখে আবার চেষ্টা করুন।');
  }
};

auth.onAuthStateChanged(startCloud);
setInterval(() => push().catch(console.error), 5000);

/* ===== সেটিংসে Authentication ===== */
document.addEventListener('DOMContentLoaded', () => {
  if (!$('sDark')) return;
  $('sDark').closest('.box').parentNode.insertAdjacentHTML('beforeend', `<div class="box"><h4>Authentication</h4>
    <p id="authInfo" style="margin:0 0 10px;overflow-wrap:anywhere">অপেক্ষা করুন…</p>
    <button class="wide green" id="authBtn" hidden></button></div>`);
  // বন্ধু ট্যাবে লগইন/লগআউট বাটন লুকানো থাকবে
  document.head.insertAdjacentHTML('beforeend', '<style>#social #login, #social #logout { display:none; }</style>');
  $('social').insertAdjacentHTML('afterbegin', '<p id="loginHint" hidden>বন্ধু ফিচার ব্যবহার করতে প্রোফাইল → সেটিংসের একদম নিচ থেকে লগইন করুন।</p>');
  auth.onAuthStateChanged(user => {
    $('loginHint').hidden = !!user;
    const info = $('authInfo'), btn = $('authBtn');
    info.textContent = user ? `লগইন করা আছে: ${user.email?.replace('@phone.zix-note.firebaseapp.com', '') || 'ইমেইল পাওয়া যায়নি'}` : 'আপনি লগইন করেননি।';
    btn.textContent = user ? 'লগআউট' : 'Google দিয়ে লগইন করুন';
    btn.hidden = false;
    btn.onclick = () => (user ? $('logout') : $('login')).onclick();
  });
});

/* ===== চ্যাট ফিচার: টাইপিং, অ্যাক্টিভ, ডেলিভারি/সিন, থিম ===== */
(() => {
  const T = (bn, en) => data.lang === 'en' ? en : bn;
  const COLORS = ['#0b6bcb', '#6d4aff', '#008069', '#db2777', '#ea580c', '#111827'];
  const watch = {};      // প্রতিটা বন্ধুর শেষ মেসেজ (ডেলিভারি জানাতে)
  const marks = {};      // আগে যা লেখা হয়েছে, বারবার না লেখার জন্য
  let stops = [], docs = [], peer = {}, typingUntil = 0, lastTyped = 0, failed = [];

  document.head.insertAdjacentHTML('beforeend', `<style>
body #chat:not([hidden]) { display:flex; flex-direction:column; }
body #chat #chatBack { align-self:flex-start; }
#chatSub { min-height:18px; margin-bottom:6px; opacity:.7; }
body #chat #msgs { flex:1; min-height:0; max-height:none; display:flex; flex-direction:column; padding:10px; border-radius:14px; background-size:cover; background-position:center; }
body #chat #msgs p { align-self:flex-start; max-width:80%; white-space:pre-wrap; }
body #chat #msgs p.mine { align-self:flex-end; background:var(--chat,#0b6bcb); }
body #chat #msgs p small.tk[class] { margin-left:8px; font-size:11px; color:#e5e7eb !important; white-space:nowrap; }
body #chat #msgs p small.tk.seen[class] { color:#7dd3fc !important; font-weight:700; }
#themeBar { display:flex; flex-wrap:wrap; gap:8px; align-items:center; margin:6px 0; }
#themeBar[hidden] { display:none; }
body #chat #themeBar button { width:34px; height:34px; padding:0; margin:0; border-radius:50%; flex:none; }
body #chat #themeBar button.txt { width:auto; border-radius:17px; padding:0 12px; }
</style>`);
  $('chatName').insertAdjacentHTML('afterend', `<small id="chatSub"></small>
    <button class="gray" id="themeBtn" style="align-self:flex-start">🎨 ${T('থিম', 'Theme')}</button>
    <div id="themeBar" hidden>${COLORS.map(c => `<button data-c="${c}" style="background:${c}" aria-label="${c}"></button>`).join('')}
    <button class="txt gray" id="themePic">${T('ছবি', 'Photo')}</button><button class="txt gray" id="themeOff">${T('ডিফল্ট', 'Default')}</button>
    <input type="file" id="themeFile" accept="image/*" hidden></div>`);

  const state = (id, uid) => db.doc(`pairs/${id}/state/${uid}`);
  const themeRef = id => db.doc(`pairs/${id}/theme/main`);
  const ms = d => d.data({ serverTimestamps: 'estimate' }).at?.toMillis() || Date.now();
  function mark(id, key, value) {
    const k = `${me.uid}/${id}/${key}`;
    if ((marks[k] || 0) >= value) return;
    marks[k] = value;
    state(id, me.uid).set({ [key]: value }, { merge: true }).catch(e => { delete marks[k]; console.warn(e); });
  }

  function draw() {
    const box = $('msgs');
    const bottom = box.scrollHeight - box.scrollTop - box.clientHeight < 60;
    const bubble = (text, mine, tick = '', seen = false) =>
      `<p class="${mine ? 'mine' : ''}">${esc(text)}${mine ? `<small class="tk ${seen ? 'seen' : ''}">${tick}</small>` : ''}</p>`;
    box.innerHTML = docs.map(d => {
      const m = d.data(), mine = m.from === me?.uid, at = ms(d);
      if (!mine) return bubble(m.text, false);
      if (d.metadata.hasPendingWrites) return bubble(m.text, true, `🕓 ${T('পাঠানো হচ্ছে', 'Sending')}`);
      if (at <= (peer.read || 0)) return bubble(m.text, true, `✓✓ ${T('দেখেছে', 'Seen')}`, true);
      return bubble(m.text, true, at <= (peer.delivered || 0) ? '✓✓' : '✓');
    }).join('') + failed.filter(f => f.id === chatId).map(f => bubble(f.text, true, `⚠ ${T('পাঠানো যায়নি', 'Not sent')}`)).join('');
    if (bottom) box.scrollTop = box.scrollHeight;
  }

  function status() {
    const p = pairs.find(x => x.id === chatId);
    if (!p) return;
    const u = users[other(p)], seen = (u?.seen || 0) * 60000;
    const time = new Date(seen).toLocaleString(data.lang === 'en' ? 'en-GB' : 'bn-BD', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
    const text = Date.now() < typingUntil ? T('টাইপ করছে…', 'typing…')
      : Date.now() - seen < 150000 ? T('🟢 এখন অ্যাক্টিভ', '🟢 Active now')
      : seen ? T('শেষ দেখা: ', 'Last seen: ') + time : '';
    if ($('chatSub').textContent !== text) $('chatSub').textContent = text;
  }

  function seenNow() {
    if (!chatId || document.hidden) return;
    const last = [...docs].reverse().find(d => d.data().from !== me.uid);
    if (last) { mark(chatId, 'delivered', ms(last)); mark(chatId, 'read', ms(last)); }
  }

  closeChat = () => {
    if (chatId && me && lastTyped) state(chatId, me.uid).set({ typing: 0 }, { merge: true }).catch(console.warn);
    stops.forEach(s => s());
    stops = []; docs = []; peer = {}; typingUntil = lastTyped = 0; chatId = null;
    $('msgs').innerHTML = ''; $('msg').value = '';
    $('themeBar').hidden = true; $('chat').hidden = true;
  };

  openChat = p => {
    closeChat();
    const id = chatId = p.id;
    $('chat').hidden = false;
    $('chatName').textContent = p.names[other(p)] || T('বন্ধু', 'Friend');
    let first = true;
    stops = [
      db.collection(`pairs/${id}/messages`).orderBy('at').limitToLast(50)
        .onSnapshot({ includeMetadataChanges: true }, s => { docs = s.docs; draw(); seenNow(); }, fail),
      state(id, other(p)).onSnapshot(d => {
        const next = d.data() || {};
        if (!first && next.typing !== peer.typing) typingUntil = next.typing ? Date.now() + 6000 : 0;
        first = false; peer = next; draw(); status();
      }, console.warn),
      themeRef(id).onSnapshot(d => {
        const t = d.data() || {};
        $('chat').style.setProperty('--chat', t.color || '#0b6bcb');
        $('msgs').style.backgroundImage = t.bg?.startsWith('data:image/jpeg;base64,') ? `url("${t.bg}")` : '';
      }, console.warn)
    ];
    status();
  };

  $('msg').addEventListener('input', () => {
    if (!chatId || Date.now() - lastTyped < 3000) return;
    lastTyped = Date.now();
    state(chatId, me.uid).set({ typing: lastTyped }, { merge: true }).catch(console.warn);
  });

  $('sendMsg').onclick = () => {
    const text = $('msg').value.trim(), id = chatId;
    if (!text || !id) return;
    $('msg').value = ''; lastTyped = 0;
    state(id, me.uid).set({ typing: 0 }, { merge: true }).catch(console.warn);
    db.collection(`pairs/${id}/messages`).add({ from: me.uid, text, at: firebase.firestore.FieldValue.serverTimestamp() })
      .catch(e => { console.error(e); failed.push({ id, text }); draw(); });
  };

  const setTheme = value => chatId && themeRef(chatId).set(value, { merge: true }).catch(fail);
  $('themeBtn').onclick = () => { $('themeBar').hidden = !$('themeBar').hidden; };
  $('themeBar').addEventListener('click', e => { if (e.target.dataset.c) setTheme({ color: e.target.dataset.c }); });
  $('themeOff').onclick = () => setTheme({ color: '', bg: '' });
  $('themePic').onclick = () => $('themeFile').click();
  $('themeFile').onchange = async e => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    try {
      const img = await createImageBitmap(file), k = Math.min(1, 720 / Math.max(img.width, img.height));
      const c = Object.assign(document.createElement('canvas'), { width: img.width * k, height: img.height * k });
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      const bg = c.toDataURL('image/jpeg', .6);
      if (bg.length > 300000) return alert(T('ছবিটা অনেক বড়, অন্য ছবি দিন।', 'Photo is too large. Try another.'));
      setTheme({ bg });
    } catch (err) { console.error(err); alert(T('এই ছবিটা খোলা যায়নি।', 'Could not open this photo.')); }
  };

  setInterval(() => {
    const friends = me ? pairs.filter(p => p.status === 'accepted') : [];
    Object.keys(watch).filter(id => !friends.some(p => p.id === id)).forEach(id => { watch[id](); delete watch[id]; });
    friends.filter(p => !watch[p.id]).forEach(p => {
      watch[p.id] = db.collection(`pairs/${p.id}/messages`).orderBy('at').limitToLast(1).onSnapshot(s => {
        const d = s.docs[0];
        if (me && d && d.data().from !== me.uid) mark(p.id, 'delivered', ms(d));
      }, () => { delete watch[p.id]; });
    });
    if (me && chatId) { seenNow(); status(); }
  }, 1500);
})();
