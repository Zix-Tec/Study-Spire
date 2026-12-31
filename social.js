firebase.initializeApp({
  apiKey: "AIzaSyDbYTej14b0XgVyRmmIXiLSNueT7WSq__Q",
  authDomain: "zix-note.firebaseapp.com",
  projectId: "zix-note",
  storageBucket: "zix-note.firebasestorage.app",
  messagingSenderId: "529766143124",
  appId: "1:529766143124:web:961ba93317b52c0b1d5081"
});
const auth = firebase.auth(), db = firebase.firestore();

// imgBB-এর ফ্রি API key নিচের '' এর ভেতরে বসান (https://api.imgbb.com থেকে পাবেন)
const IMGBB_KEY = '6f55f2596e1b7f89179b7a162a3ca81d';
// ছবি imgBB-তে তুলে লিংক ফেরত দেয়; key না থাকলে বা আপলোড ব্যর্থ হলে আগের মতো ছবিটাই ফায়ারস্টোরে যাবে
// ttl (সেকেন্ড) দিলে imgBB ওই সময় পরে ছবিটা নিজেই মুছে দেয়
async function hostImage(dataUrl, ttl) {
  if (!IMGBB_KEY) return dataUrl;
  try {
    const form = new FormData();
    form.append('image', dataUrl.split(',')[1]);
    const res = await fetch(`https://api.imgbb.com/1/upload?key=${IMGBB_KEY}${ttl ? `&expiration=${ttl}` : ''}`, { method: 'POST', body: form });
    const url = (await res.json()).data?.url;
    if (url && isPicture(url)) return url;
    console.error('imgBB upload failed', res.status);
  } catch (err) { console.error(err); }
  return dataUrl;
}
// চ্যাটের ছবি এত দিন পরে মুছে যাবে
const PHOTO_DAYS = 7;
const oldPhoto = (m, at) => !!m.img && Date.now() - at > PHOTO_DAYS * 86400000;
async function removeOldPhotos(id) {
  const done = `fnPhotoClean/${id}`;
  if (Date.now() - (+localStorage.getItem(done) || 0) < 86400000) return;
  try {
    localStorage.setItem(done, Date.now());
    const snap = await db.collection(`pairs/${id}/messages`).where('img', '>', '').get();
    await Promise.allSettled(snap.docs.filter(d => d.data().at && oldPhoto(d.data(), d.data().at.toMillis())).map(d => d.ref.delete()));
  } catch (err) { console.warn(err); }
}
const isPicture = s => /^data:image\/jpeg;base64,[A-Za-z0-9+\/=]+$|^https:\/\/i\.ibb\.co\/[\w.\/-]+$/.test(String(s || ''));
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

// প্রোফাইল ছবির ছোট কপি, যাতে ডাটা কম খরচ হয়
let thumbFrom = '', thumb = '';
function myThumb() {
  const src = localStorage.getItem('zixNotePhoto') || '';
  if (src !== thumbFrom) {
    thumbFrom = src;
    thumb = '';
    if (src) {
      const img = new Image();
      img.onload = () => {
        const c = Object.assign(document.createElement('canvas'), { width: 160, height: 160 });
        c.getContext('2d').drawImage(img, 0, 0, 160, 160);
        thumb = c.toDataURL('image/jpeg', 0.7);
      };
      img.src = src;
    }
  }
  return thumb;
}

async function sync() {
  if (!me) return;
  const week = dayKey(weekStart());
  const seconds = Object.entries(data.days).filter(([k]) => k >= week)
    .reduce((a, [, list]) => a + list.reduce((b, s) => b + (s.live ? Math.floor(s.sec / 3600) * 3600 : s.sec), 0), 0);
  const r = data.share !== false && data.running;
  const studying = r ? { subject: String(r.subject || '').slice(0, 60), start: r.start, end: r.start + (r.limit || 21600) * 1000 } : null;
  const profile = { name: myName(), level: data.level, week, seconds, studying };
  const prevStart = weekStart();
  prevStart.setDate(prevStart.getDate() - 7);
  const from = dayKey(prevStart);
  profile.prev = Object.entries(data.days).filter(([k]) => k >= from && k < week)
    .reduce((t, [, list]) => t + list.reduce((b, x) => b + x.sec, 0), 0);
  // বন্ধুদের "আজ মোট" দেখানোর জন্য
  profile.day = dayKey(new Date());
  profile.today = (data.days[profile.day] || []).reduce((t, x) => t + (x.live ? 0 : x.sec), 0);
  profile.rank = data.rank !== false;
  profile.photo = myThumb();
  // Active দেখাতে আর বন্ধু সাজেশনের জন্য
  if (data.share !== false) {
    if (!document.hidden) profile.seen = Math.floor(Date.now() / 900000) * 15;
    profile.friends = pairs.filter(p => p.status === 'accepted').slice(0, 50).map(p => ({ id: other(p), name: p.names[other(p)] || 'Student' }));
  }
  if (JSON.stringify(profile) !== lastSync) {
    await db.doc(`users/${me.uid}`).set(profile);
    lastSync = JSON.stringify(profile);
  }
}

// বন্ধুদের ডাটা সরাসরি (লাইভ) শোনা হয়
const users = {}, watching = {};
const isLive = u => u.studying && Date.now() < (u.studying.end || Infinity) && Date.now() - u.studying.start < 6 * 3600000;

function notify(u) {
  const text = `${u.name} পড়তে বসেছে 📚 ${u.studying.subject}`;
  if ('Notification' in window && Notification.permission === 'granted')
    navigator.serviceWorker.ready.then(r => r.showNotification('FocusNest', { body: text, icon: 'icon-192-v2.png' }));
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

// অনলাইন ব্যাকআপ প্রতি সেকেন্ডে না লিখে ১০ মিনিটে একবার
const perMinute = (k, v) => v?.live ? { ...v, sec: Math.floor(v.sec / 600) * 600, end: v.start + Math.floor(v.sec / 600) * 600000 } : v;
const pack = () => JSON.stringify({ data: JSON.stringify(data, perMinute), photo: localStorage.getItem(PHOTO_KEY) || '' });

// দুই ফোনেই বদল হলে পড়ার সেশনগুলো একসাথে রাখা হয়
function merge(cloud, local) {
  const a = JSON.parse(cloud.data), b = JSON.parse(local.data);
  const out = { ...b, ...a, days: { ...a.days }, todos: { ...b.todos, ...a.todos } };
  for (const [day, list] of Object.entries(b.days || {})) {
    const all = new Map([...list, ...(out.days[day] || [])].sort((x, y) => !!y.live - !!x.live).map(s => [s.start, s]));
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
  (sessionStorage.setItem('fnAuto', '1'), location.reload());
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
      // নতুন অ্যাকাউন্টে আগে থেকেই ৫টা বিষয়
      if (!data.subjects?.length && !Object.values(data.days).some(l => l.length)) {
        data.subjects = ['Bangla', 'English', 'ICT', 'Physics', 'Chemistry'];
        save();
        return push().then(() => { leaving = true; (sessionStorage.setItem('fnAuto', '1'), location.reload()); }).catch(fail);
      }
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
  (sessionStorage.setItem('fnAuto', '1'), location.reload());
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
    const o = data.chat?.[id] || {};
    if (o.restrict || (key === 'read' && o.read === false)) return;
    const k = `${me.uid}/${id}/${key}`;
    if ((marks[k] || 0) >= value) return;
    marks[k] = value;
    state(id, me.uid).set({ [key]: value }, { merge: true }).catch(e => { delete marks[k]; console.warn(e); });
  }

  // ছবি ডাউনলোড আটকানো এবং মেসেজ চেপে ধরে রিয়েক্ট
  const REACTS = ['❤️', '😆', '😮', '😢', '😠', '👍'];
  let myReact = {}, holdTimer = 0, start = null;
  document.head.insertAdjacentHTML('beforeend', `<style>
#msgs p { -webkit-user-select:none; user-select:none; -webkit-touch-callout:none; }
#msgs img { pointer-events:none; -webkit-user-drag:none; -webkit-touch-callout:none; }
#msgs p[data-r] { position:relative; margin-bottom:16px !important; }
#msgs p[data-r]::after { content:attr(data-r); position:absolute; right:8px; bottom:-14px; padding:1px 6px; border-radius:12px; background:#fff; box-shadow:0 1px 4px rgba(0,0,0,.3); font-size:13px; line-height:18px; white-space:nowrap; }
#reactBar { position:fixed; z-index:30; display:flex; padding:4px 6px; border-radius:30px; background:#fff; box-shadow:0 4px 18px rgba(0,0,0,.3); }
#reactBar[hidden] { display:none; }
body #reactBar button { margin:0; padding:5px 6px; border:0; border-radius:50%; background:none; font-size:25px; }
body #reactBar button.on { background:#dbeafe; }
body #reactBar button.unsend { font-size:14px; font-weight:700; color:#dc2626; }
</style>`);
  document.body.insertAdjacentHTML('beforeend', '<div id="reactBar" hidden></div>');
  const bar = $('reactBar');
  const hideBar = () => { bar.hidden = true; };
  const showBar = el => {
    if (!chatId) return;
    const id = el.dataset.id, box = el.getBoundingClientRect();
    bar.dataset.id = id; bar.dataset.chat = chatId;
    bar.innerHTML = REACTS.map(x => `<button class="${myReact[id] === x ? 'on' : ''}">${x}</button>`).join('')
      + (el.classList.contains('mine') ? '<button class="unsend">Unsend</button>' : '');
    bar.hidden = false;
    bar.style.top = Math.max(8, box.top - 56) + 'px';
    bar.style.left = Math.max(8, Math.min(innerWidth - bar.offsetWidth - 8, box.left)) + 'px';
  };
  const cancelHold = () => clearTimeout(holdTimer);
  $('msgs').addEventListener('pointerdown', e => {
    hideBar(); cancelHold();
    const el = e.target.closest('p[data-id]');
    if (!el) return;
    start = [e.clientX, e.clientY];
    holdTimer = setTimeout(() => showBar(el), 450);
  });
  $('msgs').addEventListener('pointermove', e => { if (start && Math.hypot(e.clientX - start[0], e.clientY - start[1]) > 10) cancelHold(); });
  ['pointerup', 'pointercancel', 'pointerleave'].forEach(n => $('msgs').addEventListener(n, cancelHold));
  $('msgs').addEventListener('scroll', hideBar);
  $('msgs').addEventListener('dragstart', e => e.preventDefault());
  $('msgs').addEventListener('contextmenu', e => {
    e.preventDefault(); cancelHold();
    const el = e.target.closest('p[data-id]');
    if (el) showBar(el);
  });
  bar.addEventListener('click', e => {
    const b = e.target.closest('button');
    if (!b || bar.dataset.chat !== chatId) return hideBar();
    if (b.classList.contains('unsend')) {
      const ref = db.doc(`pairs/${chatId}/messages/${bar.dataset.id}`);
      hideBar();
      if (confirm(T('মেসেজটি সবার কাছ থেকে মুছে ফেলবেন?', 'Unsend this message for everyone?')))
        ref.delete().catch(err => { console.error(err); alert(T('মেসেজটি মোছা যায়নি।', 'Could not unsend.')); });
      return;
    }
    const id = bar.dataset.id, value = myReact[id] === b.textContent ? firebase.firestore.FieldValue.delete() : b.textContent;
    hideBar();
    state(chatId, me.uid).set({ react: { [id]: value } }, { merge: true })
      .catch(err => { console.error(err); alert(T('রিয়েক্ট দেওয়া যায়নি।', 'Could not react.')); });
  });

  function draw() {
    const box = $('msgs');
    const bottom = box.scrollHeight - box.scrollTop - box.clientHeight < 80;
    const list = docs.filter(d => ms(d) > (data.chat?.[chatId]?.cleared || 0) && !oldPhoto(d.data(), ms(d)));
    let prev = 0;
    const more = docs.length >= limit ? `<button id="moreMsgs">${T('আগের মেসেজ দেখুন', 'Load older messages')}</button>` : '';
    box.innerHTML = more + list.map((d, i) => {
      const m = d.data(), mine = m.from === me?.uid, at = ms(d);
      const time = at - prev > 1800000 ? `<time>${new Date(at).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</time>` : '';
      prev = at;
      const pic = isPicture(m.img);
      const body = pic ? `<img src="${esc(m.img)}" alt="photo">` : esc(m.text);
      const note = !mine || i !== list.length - 1 ? '' : d.metadata.hasPendingWrites ? 'Sending'
        : at <= (peer.read || 0) ? 'Seen' : at <= (peer.delivered || 0) ? 'Delivered' : 'Sent';
      const got = [myReact[d.id], peer.react?.[d.id]].filter(x => REACTS.includes(x)).join('');
      return `${time}<p data-id="${d.id}" ${got ? `data-r="${got}"` : ''} class="${mine ? 'mine' : ''} ${pic ? 'pic' : ''}">${body}</p>${note ? `<small>${note}</small>` : ''}`;
    }).join('') + failed.filter(f => f.id === chatId).map(f => `<p class="mine">${esc(f.text)}</p><small>Not sent</small>`).join('');
    if (bottom) box.scrollTop = box.scrollHeight;
  }

  function status() {
    const p = pairs.find(x => x.id === chatId);
    if (!p) return;
    const u = users[other(p)], seen = (u?.seen || 0) * 60000;
    const time = new Date(seen).toLocaleString(data.lang === 'en' ? 'en-GB' : 'bn-BD', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
    const text = Date.now() < typingUntil ? T('টাইপ করছে…', 'typing…')
      : Date.now() - seen < 960000 ? T('🟢 এখন অ্যাক্টিভ', '🟢 Active now')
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
    hideBar(); myReact = {};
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
    myReact = {};
    stops = [
      state(id, me.uid).onSnapshot(d => { myReact = d.data()?.react || {}; draw(); }, console.warn),
      () => stopMsgs(),
      state(id, other(p)).onSnapshot(d => {
        const next = d.data() || {};
        if (!first && next.typing !== peer.typing) typingUntil = next.typing ? Date.now() + 8000 : 0;
        first = false; peer = next; draw(); status();
      }, console.warn),
      themeRef(id).onSnapshot(d => {
        const t = d.data() || {};
        $('chat').style.setProperty('--chat', t.color || '#0b6bcb');
        $('msgs').style.backgroundImage = isPicture(t.bg) ? `url("${t.bg}")` : '';
      }, console.warn)
    ];
    limit = 20;
    loadMessages(id);
    status();
  };
  let limit = 20, stopMsgs = () => {};
  function loadMessages(id) {
    stopMsgs();
    stopMsgs = db.collection(`pairs/${id}/messages`).orderBy('at').limitToLast(limit)
      .onSnapshot({ includeMetadataChanges: true }, s => { docs = s.docs; draw(); seenNow(); }, fail);
  }
  $('msgs').addEventListener('click', e => {
    if (e.target.id === 'moreMsgs' && chatId) { limit += 20; loadMessages(chatId); }
  });

  $('msg').addEventListener('input', () => {
    const o = data.chat?.[chatId] || {};
    if (!chatId || o.typing === false || o.restrict || Date.now() - lastTyped < 6000) return;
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
      setTheme({ bg: await hostImage(bg) });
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

/* ===== মেসেজ পর্দা ও অপশন মেনু ===== */
document.addEventListener('DOMContentLoaded', () => setTimeout(() => {
  if (!$('chat')) return;
  document.head.insertAdjacentHTML('beforeend', `<style>
body #chat:not([hidden]) { padding:0; overflow:hidden; display:flex; flex-direction:column; }
#chat #cHead { display:flex; align-items:center; gap:10px; padding:10px 12px; border-bottom:1px solid #ddd; }
#chat #cHead div { flex:1; min-width:0; } #chat #chatName { margin:0; font-size:18px; } #chat #chatSub { margin:0; display:block; }
body #chat #cHead button, body #chat #bar button { background:none !important; border:0; color:#0b6bff !important; font-size:28px; padding:4px 8px; margin:0; width:auto; flex:none; align-self:center; }
#cPic { width:44px; height:44px; flex:none; border-radius:50%; background:#0b6bff; color:#fff; display:flex; align-items:center; justify-content:center; font-weight:700; overflow:hidden; }
#cPic img { width:100%; height:100%; object-fit:cover; }
body #chat #msgs { border-radius:0; margin:0; }
body #chat #msgs::before { content:''; margin-top:auto; }
body #chat #msgs p { margin:2px 0; border-radius:20px; padding:10px 15px; flex:none; }
body #chat #msgs p.pic { background:none; padding:0; } #chat #msgs p img { display:block; max-width:100%; border-radius:16px; }
#chat #msgs time, #chat #msgs small { flex:none; font-size:12px; opacity:.6; } #chat #msgs time { align-self:center; margin:12px 0 6px; } #chat #msgs small { align-self:flex-end; }
#chat > .row:not(#bar) { display:none; }
#chat #bar { display:flex; gap:6px; padding:8px; margin:0; } #chat #bar input { flex:1; min-width:0; border-radius:24px; padding:12px 16px; }
#chat #themeBar { padding:0 12px; }
#cMenu { position:fixed; inset:0; z-index:2; background:#000; color:#eee; overflow-y:auto; padding:12px; } #cMenu[hidden] { display:none; }
body #cMenu button { display:flex; gap:20px; align-items:center; width:100%; margin:0; padding:15px 10px; background:none !important; border:0; color:#eee !important; font-size:18px; text-align:left; }
#cMenu button small { display:block; opacity:.6; font-size:13px; } #cMenu i { font-style:normal; width:30px; text-align:center; }
body #cMenu button.del { color:#ff7b72 !important; }
html body #chat #cMenu button, html body #chat #cMenu button * { color:#f3f4f6 !important; -webkit-text-fill-color:#f3f4f6 !important; text-shadow:none !important; }
html body #chat #cMenu button small { color:#b6bcc6 !important; -webkit-text-fill-color:#b6bcc6 !important; opacity:1; }
html body #chat #cMenu button.del, html body #chat #cMenu button.del * { color:#ff7b72 !important; -webkit-text-fill-color:#ff7b72 !important; }
html body #chat #cHead > div { display:flex; flex-direction:column; justify-content:center; min-height:44px; }
html body #chat #cHead #chatName { margin:0 !important; padding:0; line-height:1.25; }
html body #chat #cHead #chatSub { min-height:0; margin:0; }
html body #chat #cHead #chatSub:empty { display:none; }
html body #chat #bar #sendMsg { background:none !important; border:0 !important; box-shadow:none !important; }
</style>`);
  const chat = $('chat'), bar = $('msg').parentNode;
  chat.insertAdjacentHTML('afterbegin', '<div id="cHead"><span id="cPic"></span><div></div><button id="cMore" aria-label="Options">⋮</button></div>');
  $('cHead').prepend($('chatBack'));
  $('chatBack').textContent = '‹';
  $('cHead').querySelector('div').append($('chatName'), $('chatSub'));
  $('themeBtn').hidden = true;
  bar.id = 'bar';
  chat.append($('themeBar'), bar);
  bar.insertAdjacentHTML('afterbegin', '<button id="cImg" aria-label="Send photo">🖼</button><input type="file" id="cFile" accept="image/*" hidden>');
  chat.insertAdjacentHTML('beforeend', '<div id="cMenu" hidden></div>');

  const opt = () => ((data.chat ||= {})[chatId] ||= {});
  const friend = () => pairs.find(p => p.id === chatId);
  const header = () => {
    const p = friend();
    if (!p) return;
    const u = users[other(p)], name = data.chat?.[chatId]?.nick || p.names[other(p)] || 'Friend';
    const photo = String(u?.photo || '');
    const pic = photo.startsWith('data:image/') ? `<img src="${esc(photo)}" alt="">` : esc([...name][0].toUpperCase());
    if ($('cPic').dataset.h !== pic) { $('cPic').dataset.h = pic; $('cPic').innerHTML = pic; }
    if ($('chatName').textContent !== name) $('chatName').textContent = name;
  };
  const menu = () => {
    const o = opt();
    const item = (k, icon, title, sub = '', attr = '') => `<button data-m="${k}" ${attr}><i>${icon}</i><span>${title}<small>${sub}</small></span></button>`;
    $('cMenu').innerHTML = item('back', '‹', '') + item('nick', '✏️', 'Nickname') + item('theme', '🎨', 'Theme')
      + item('read', '👁', 'Read receipts', o.read === false ? 'Off' : 'On') + item('typing', '💬', 'Typing indicator', o.typing === false ? 'Off' : 'On')
      + item('perm', '🛡', 'Message permissions') + item('restrict', '⊘', 'Restrict', o.restrict ? 'On' : 'Off')
      + item('block', '⛔', 'Block', '', 'data-old="block"') + item('report', '⚠️', 'Report', 'Give feedback and report conversation', 'data-old="report"')
      + item('del', '🗑', 'Delete conversation', '', 'class="del"');
    $('cMenu').hidden = false;
  };
  $('cMore').onclick = menu;
  $('cMenu').addEventListener('click', e => {
    const k = e.target.closest('[data-m]')?.dataset.m;
    if (!k) return;
    const o = opt();
    if (k === 'read' || k === 'typing') o[k] = o[k] === false;
    if (k === 'restrict') o.restrict = !o.restrict;
    if (k === 'nick') { const n = prompt('Nickname', o.nick || ''); if (n !== null) o.nick = n.trim().slice(0, 40); }
    if (k === 'perm') alert('শুধু আপনার গ্রহণ করা বন্ধুই মেসেজ পাঠাতে পারে। আটকাতে চাইলে Block করুন।');
    if (k === 'del' && confirm('আপনার দিক থেকে আগের সব মেসেজ লুকিয়ে ফেলবেন?')) o.cleared = Date.now();
    save();
    header();
    if (k === 'back' || k === 'theme' || k === 'del') $('cMenu').hidden = true;
    else if (k !== 'block' && k !== 'report') menu();
    if (k === 'theme') $('themeBar').hidden = false;
    if (k === 'del') { const p = friend(); if (p) openChat(p); }
  });

  const open = openChat, close = closeChat;
  openChat = p => {
    // প্রতি বন্ধুর সাথে প্রথমবার চ্যাট খোলার আগে একবার সতর্কবার্তা
    const warned = `fnPhotoWarn/${me.uid}/${p.id}`;
    if (!localStorage.getItem(warned)) {
      alert(data.lang === 'en' ? '⚠️ Do not share your sensitive photos.' : '⚠️ আপনার সংবেদনশীল ছবি শেয়ার করবেন না।');
      localStorage.setItem(warned, '1');
    }
    open(p); $('cMenu').hidden = true; header(); buttons(); removeOldPhotos(p.id);
  };
  closeChat = () => { close(); $('cMenu').hidden = true; };
  const send = $('sendMsg').onclick;
  const buttons = () => { $('sendMsg').textContent = $('msg').value.trim() ? '➤' : '👍'; };
  $('sendMsg').onclick = () => { if (!$('msg').value.trim()) $('msg').value = '👍'; send(); buttons(); };
  $('msg').addEventListener('input', buttons);
  $('cImg').onclick = () => $('cFile').click();
  $('cFile').onchange = async e => {
    const file = e.target.files[0], id = chatId;
    e.target.value = '';
    if (!file || !id) return;
    try {
      const pic = await createImageBitmap(file), k = Math.min(1, 720 / Math.max(pic.width, pic.height));
      const c = Object.assign(document.createElement('canvas'), { width: pic.width * k, height: pic.height * k });
      c.getContext('2d').drawImage(pic, 0, 0, c.width, c.height);
      const img = c.toDataURL('image/jpeg', 0.6);
      if (img.length > 300000) return alert('ছবিটা অনেক বড়, অন্য ছবি দিন।');
      await db.collection(`pairs/${id}/messages`).add({ from: me.uid, text: '', img: await hostImage(img, PHOTO_DAYS * 86400), at: firebase.firestore.FieldValue.serverTimestamp() });
    } catch (err) { console.error(err); alert('ছবি পাঠানো যায়নি।'); }
  };
  setInterval(header, 2000);
}));

/* ===== লিডারবোর্ড ===== */
(() => {
  const T = (bn, en) => data.lang === 'en' ? en : bn;
  let last = false;
  document.head.insertAdjacentHTML('beforeend', `<style>
#lbOpen { display:flex; align-items:center; gap:12px; width:calc(100% - 40px); margin:10px 20px; padding:12px 16px; border:0; border-radius:16px; background:linear-gradient(90deg,#4f46e5,#9333ea); color:#fff; text-align:left; }
#lbOpen i { font-style:normal; font-size:26px; } #lbOpen span { flex:1; font-size:19px; } #lbOpen small { display:block; font-size:12px; color:#fef08a; }
#lb { position:fixed; inset:0; z-index:9; overflow-y:auto; background:#fff; color:#111827; padding:18px 18px 90px; }
#lb[hidden] { display:none; }
#lb header { display:flex; align-items:center; gap:12px; } #lb header h2 { flex:1; text-align:center; margin:0 44px 0 0; font-size:22px; }
#lb button { margin:0; border:0; background:none; color:inherit; }
#lb #lbX { width:40px; height:40px; padding:0; flex:none; border:1px solid #111; border-radius:12px; font-size:18px; }
#lb .seg { display:flex; margin:18px 0; padding:3px; background:#eee; border-radius:12px; }
#lb .seg button { flex:1; padding:9px; border-radius:10px; font-weight:700; } #lb .seg button.on { background:#fff; }
#lb .sum { border:1px solid #777; border-radius:14px; padding:14px; text-align:center; } #lb .sum b { display:block; font-size:30px; margin-top:6px; }
#lb h4 { text-align:center; font-weight:400; }
#lb .p { display:flex; align-items:center; gap:14px; margin:12px 0; padding:14px; border:1px solid #e5e7eb; border-bottom-width:4px; border-radius:16px; }
#lb .av { width:64px; height:64px; flex:none; display:flex; align-items:center; justify-content:center; border-radius:50%; border:3px solid; font-size:26px; font-weight:700; }
#lb .no { display:inline-block; min-width:26px; line-height:26px; margin-right:8px; border-radius:13px; text-align:center; color:#fff; }
#lb .p div { min-width:0; overflow-wrap:anywhere; } #lb .p small { display:block; font-size:18px; margin-top:6px; color:#1e1b4b; }
#lb footer { position:fixed; left:0; right:0; bottom:0; background:#fff; border-top:2px solid #ddd; padding:14px 18px calc(14px + env(safe-area-inset-bottom)); }
#lb footer label { display:flex; justify-content:flex-end; gap:12px; margin:0; } #lb footer input { width:22px; height:22px; flex:none; accent-color:#22c55e; }
#lb #lbInfo { width:22px; height:22px; padding:0; margin-left:6px; border:2px solid #111; border-radius:50%; font-weight:700; line-height:1; }
#lb .av img { width:100%; height:100%; border-radius:50%; object-fit:cover; }
#lb .av { width:84px; height:84px; overflow:hidden; }
#lb .no { width:30px; height:30px; line-height:30px; border-radius:50%; vertical-align:middle; }
#lb .no svg { width:22px; height:22px; vertical-align:middle; }
#lb footer input { appearance:none; position:relative; width:52px; height:30px; border-radius:15px; background:#d1d5db; cursor:pointer; }
#lb footer input::after { content:''; position:absolute; top:3px; left:3px; width:24px; height:24px; border-radius:50%; background:#fff; }
#lb footer input:checked { background:#34c759; }
#lb footer input:checked::after { left:25px; }
</style>`);
  document.body.insertAdjacentHTML('beforeend', '<div id="lb" hidden></div>');
  const hm = sec => `${Math.floor(sec / 3600)}h ${String(Math.floor(sec % 3600 / 60)).padStart(2, '0')}m`;

  const medal = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 3h12l-3 10H9z" fill="#fff"/><path d="M12 11l1.6 3.4 3.7.4-2.8 2.5.8 3.7-3.3-1.9-3.3 1.9.8-3.7-2.8-2.5 3.7-.4z" fill="#fff"/></svg>';

  function draw() {
    if ($('lb').hidden) return;
    const start = weekStart();
    if (last) start.setDate(start.getDate() - 7);
    const end = new Date(start);
    end.setDate(end.getDate() + 6);
    const key = dayKey(start);
    const day = d => d.toLocaleDateString(data.lang === 'en' ? 'en-US' : 'bn-BD', { month: 'short', day: 'numeric' });
    const mine = Object.entries(data.days).filter(([k]) => k >= key && k <= dayKey(end))
      .reduce((t, [, l]) => t + l.reduce((b, x) => b + x.sec, 0), 0);
    const list = Object.entries(users).filter(([id, u]) => id !== me?.uid && u.rank !== false)
      .map(([id, u]) => ({ id, name: u.name, photo: u.photo, sec: u.week === key ? u.seconds : last && u.week === dayKey(weekStart()) ? u.prev || 0 : 0 }));
    if (data.rank !== false) list.push({ id: me?.uid || 'me', mine: true, name: `${data.name || me?.displayName || 'Student'} (${T('আপনি', 'You')})`, sec: mine });
    list.sort((a, b) => b.sec - a.sec);
    const colors = ['#fbbf24', '#a8a8a8', '#a8581a'];
    const html = `<header><button id="lbX" aria-label="Close">✕</button><h2>📊 ${T('লিডারবোর্ড', 'Leaderboard')}</h2></header>
      <div class="seg"><button data-w="0" class="${last ? '' : 'on'}">${T('এই সপ্তাহ', 'This week')}</button><button data-w="1" class="${last ? 'on' : ''}">${T('গত সপ্তাহ', 'Last week')}</button></div>
      <div class="sum">${day(start)} – ${day(end)}<b>${hm(list.reduce((t, x) => t + x.sec, 0))} ${T('মোট', 'total')}</b></div>
      <h4>${T('বন্ধুদের মধ্যে র‍্যাঙ্কিং', 'Contribution Ranking')} <button id="lbInfo" aria-label="${T('তথ্য', 'Info')}">i</button></h4>
      ${list.map((x, i) => {
        const c = colors[i] || '#10b981';
        const src = x.mine ? localStorage.getItem('zixNotePhoto') : x.photo;
        const photo = String(src || '').startsWith('data:image/') ? src : '';
        return `<div class="p"><span class="av" style="border-color:${c};background:${c}22">${photo ? `<img src="${esc(photo)}" alt="">` : esc([...String(x.name || '?')][0].toUpperCase())}</span>
          <div><span class="no" style="background:${c}">${i < 3 ? medal : i + 1}</span><b>${esc(x.name || 'Student')}</b><small>${hm(x.sec)} ${T('মোট', 'total')}</small></div></div>`;
      }).join('') || `<p>${T('তালিকা এখনো খালি। বন্ধু ট্যাব থেকে বন্ধু যোগ করুন।', 'No one here yet. Add friends from the Friends tab.')}</p>`}
      ${me ? '' : `<p>${T('বন্ধুদের র‍্যাঙ্কিং দেখতে লগইন করুন।', 'Log in to see your friends.')}</p>`}
      <footer><label>${T('র‍্যাঙ্কিংয়ে অংশ নিন', 'Participate in the ranking')}<input type="checkbox" id="lbJoin" ${data.rank !== false ? 'checked' : ''}></label></footer>`;
    if ($('lb').dataset.h !== html) { $('lb').dataset.h = html; $('lb').innerHTML = html; }
  }

  function banner() {
    const at = document.querySelector('#report .r-exam');
    if (!at || $('lbOpen')) return;
    at.insertAdjacentHTML('afterend', `<button id="lbOpen" data-html2canvas-ignore><i>🏆</i><span>${T('লিডারবোর্ড', 'LEADERBOARD')}<small>${T('বেশি পড়ুন, উপরে উঠুন!', 'Study more, rank higher!')}</small></span>❯</button>`);
  }
  if ($('report')) new MutationObserver(banner).observe($('report'), { childList: true });
  banner();

  document.addEventListener('click', e => {
    if (e.target.closest('#lbOpen')) { $('lb').hidden = false; draw(); }
    else if (e.target.id === 'lbX') $('lb').hidden = true;
    else if (e.target.id === 'lbInfo') alert(T('সপ্তাহ শনিবার থেকে শুক্রবার। যে যত বেশি সময় পড়বে, সে তত উপরে থাকবে।', 'The week runs Saturday to Friday. More study time ranks higher.'));
    else if (e.target.dataset.w) { last = e.target.dataset.w === '1'; draw(); }
  });
  $('lb').addEventListener('change', e => {
    if (e.target.id !== 'lbJoin') return;
    data.rank = e.target.checked; save(); draw(); sync().catch(fail);
  });
  setInterval(() => { banner(); draw(); }, 2000);
})();

/* ===== ডেভেলপারকে মেসেজ ===== */
document.addEventListener('DOMContentLoaded', () => setTimeout(() => {
  const share = $('sShare')?.closest('.box');
  if (!share) return;
  const ADMIN = 'mdmusfiqkazi6@gmail.com';
  const isAdmin = () => auth.currentUser?.email === ADMIN;
  let stop = null, uid = null;
  share.insertAdjacentHTML('afterend', `<div class="box"><h4>Contact Musfiq</h4>
    <p>যেকোনো প্রশ্ন বা সমস্যা অ্যাপের ভেতরেই জানান।</p><button class="wide green" id="supOpen">💬 মেসেজ করুন</button></div>`);
  document.body.insertAdjacentHTML('beforeend', `<style>
#sup { position:fixed; inset:0; z-index:9; display:flex; flex-direction:column; background:#fff; color:#111827; } #sup[hidden] { display:none; }
#sup header { display:flex; align-items:center; gap:10px; padding:12px; border-bottom:1px solid #ddd; } #sup header b { font-size:18px; }
#sup header button { width:auto; margin:0; }
#supList { flex:1; overflow-y:auto; display:flex; flex-direction:column; padding:12px; }
#supList p { margin:3px 0; padding:10px 15px; border-radius:18px; background:#e5e7eb; color:#111827; align-self:flex-start; max-width:80%; white-space:pre-wrap; overflow-wrap:anywhere; }
#supList p.mine { align-self:flex-end; background:#0b6bcb; color:#fff; }
#supList button { width:100%; margin:4px 0; padding:14px; text-align:left; }
#supBar { display:flex; gap:8px; padding:10px; } #supBar[hidden] { display:none; } #supBar input { flex:1; min-width:0; } #supBar button { width:auto; margin:0; }
</style><div id="sup" hidden><header><button class="gray" id="supBack">‹</button><b id="supName"></b></header><div id="supList"></div>
<div id="supBar"><input id="supMsg" maxlength="500" placeholder="মেসেজ লিখুন"><button class="green" id="supSend">পাঠান</button></div></div>`);

  const quit = () => { if (stop) stop(); stop = uid = null; $('supList').innerHTML = ''; $('supMsg').value = ''; };
  // অ্যাডমিন দেখবে সবার তালিকা
  function inbox() {
    quit();
    $('supName').textContent = 'ব্যবহারকারীদের মেসেজ';
    $('supBar').hidden = true;
    stop = db.collection('support').orderBy('at', 'desc').limit(50).onSnapshot(q => {
      $('supList').innerHTML = q.docs.map(d => `<button class="gray" data-u="${esc(d.id)}" data-n="${esc(d.data().name)}"><b>${esc(d.data().name)}</b><br>${esc(d.data().last)}</button>`).join('') || 'এখনো কোনো মেসেজ নেই।';
    }, fail);
  }
  function thread(id, name) {
    quit();
    uid = id;
    $('supName').textContent = name;
    $('supBar').hidden = false;
    stop = db.collection(`support/${id}/messages`).orderBy('at').limitToLast(100).onSnapshot(q => {
      $('supList').innerHTML = q.docs.map(d => `<p class="${d.data().from === auth.currentUser.uid ? 'mine' : ''}">${esc(d.data().text)}</p>`).join('');
      $('supList').scrollTop = $('supList').scrollHeight;
    }, fail);
  }
  $('supOpen').onclick = () => {
    if (!auth.currentUser) return alert('আগে নিচ থেকে লগইন করুন।');
    $('sup').hidden = false;
    isAdmin() ? inbox() : thread(auth.currentUser.uid, 'Musfiq Kazi');
  };
  $('supBack').onclick = () => {
    if (isAdmin() && uid) return inbox();
    quit(); $('sup').hidden = true;
  };
  $('supList').onclick = e => {
    const b = e.target.closest('[data-u]');
    if (b) thread(b.dataset.u, b.dataset.n);
  };
  $('supSend').onclick = async () => {
    const text = $('supMsg').value.trim(), id = uid;
    if (!text || !id) return;
    $('supMsg').value = '';
    const at = firebase.firestore.FieldValue.serverTimestamp();
    try {
      await db.collection(`support/${id}/messages`).add({ from: auth.currentUser.uid, text, at });
      const head = { last: text.slice(0, 80), at };
      if (!isAdmin()) head.name = myName();
      await db.doc(`support/${id}`).set(head, { merge: true });
    } catch (e) { $('supMsg').value = text; fail(e); }
  };
  auth.onAuthStateChanged(() => { quit(); $('sup').hidden = true; });
}));

/* ===== নতুন মেসেজের পপ-আপ ===== */
(() => {
  const ADMIN = 'mdmusfiqkazi6@gmail.com', subs = {};
  let started = Date.now();
  function popup(title, body, open) {
    let el = $('pop');
    if (!el) {
      el = Object.assign(document.createElement('button'), { id: 'pop' });
      el.style.cssText = 'position:fixed;left:12px;right:12px;top:calc(10px + env(safe-area-inset-top));z-index:99;width:auto;margin:0;padding:14px 16px;border:0;border-radius:16px;background:#111827;color:#fff;text-align:left;box-shadow:0 6px 24px #0006;white-space:nowrap;overflow:hidden;text-overflow:ellipsis';
      document.body.append(el);
    }
    el.innerHTML = `<b>${esc(title)}</b><br>${esc(body)}`;
    el.hidden = false;
    el.onclick = () => { el.hidden = true; open(); };
    clearTimeout(el.timer);
    el.timer = setTimeout(() => { el.hidden = true; }, 5000);
    navigator.vibrate?.(200);
    if (document.hidden && window.Notification?.permission === 'granted')
      navigator.serviceWorker.ready.then(r => r.showNotification(title, { body, icon: 'icon-192-v2.png', tag: title }));
  }
  function listen(key, query, show) {
    if (subs[key]) return;
    let first = true;
    subs[key] = query.onSnapshot(s => {
      const initial = first;
      first = false;
      if (initial) return;
      s.docChanges().forEach(c => {
        if (c.type === 'removed' || c.doc.metadata.hasPendingWrites) return;
        const m = c.doc.data();
        if (c.type === 'added' || key === 'inbox') if ((m.at?.toMillis() || 0) > started) show(m);
      });
    }, () => { delete subs[key]; });
  }
  const stopAll = () => Object.keys(subs).forEach(k => { subs[k](); delete subs[k]; });
  auth.onAuthStateChanged(() => { stopAll(); started = Date.now(); });
  setInterval(() => {
    if (!me) return;
    pairs.filter(p => p.status === 'accepted').forEach(p => listen(p.id, db.collection(`pairs/${p.id}/messages`).orderBy('at').limitToLast(1), m => {
      if (m.from === me.uid || data.chat?.[p.id]?.restrict || (chatId === p.id && !document.hidden)) return;
      popup(data.chat?.[p.id]?.nick || p.names[other(p)] || 'বন্ধু', m.text || '📷 ছবি', () => openChat(p));
    }));
    const support = () => $('supOpen')?.click();
    const reading = () => $('sup') && !$('sup').hidden && !document.hidden;
    if (me.email === ADMIN) listen('inbox', db.collection('support').orderBy('at', 'desc').limit(1), m => { if (!reading()) popup(m.name || 'নতুন মেসেজ', m.last || '', support); });
    else listen('support', db.collection(`support/${me.uid}/messages`).orderBy('at').limitToLast(1), m => { if (m.from !== me.uid && !reading()) popup('Musfiq Kazi', m.text, support); });
  }, 3000);
})();

/* ===== টাইমার ট্যাব ও স্টাডি রুমের লাইভ তালিকা ===== */
document.addEventListener('DOMContentLoaded', () => setTimeout(() => {
  const room = $('room');
  // বড় ঘড়ি আর Stop বাটন লুকানো; বিষয়ে চাপলে রুমের ঘড়ি খোলে
  const card = $('toggle')?.parentElement;
  if (card?.contains($('timer'))) card.style.setProperty('display', 'none', 'important');
  if (!room) return;
  room.insertAdjacentHTML('beforeend', '<div id="liveBox"><h4>এখন পড়ছে</h4><div id="liveList"></div></div>');
  document.head.insertAdjacentHTML('beforeend', `<style>
#room #liveBox { text-align:left; padding:0 4px 30px; } #liveList { display:flex; gap:14px; overflow-x:auto; }
#liveList > div { flex:none; width:92px; text-align:center; font-size:12px; overflow-wrap:anywhere; }
#liveList span { display:flex; align-items:center; justify-content:center; width:60px; height:60px; margin:0 auto 4px; border-radius:50%; border:2px solid #10b981; overflow:hidden; font-size:22px; }
#liveList img { width:100%; height:100%; object-fit:cover; } #liveList b, #liveList small { display:block; }
</style>`);
  setInterval(() => {
    if (room.hidden) return;
    const list = Object.entries(users).filter(([id, u]) => id !== me?.uid && isLive(u));
    const html = list.map(([, u]) => {
      const t = Math.max(0, Math.floor((Date.now() - u.studying.start) / 1000));
      const clock = [t / 3600, t / 60 % 60, t % 60].map(n => String(Math.floor(n)).padStart(2, '0')).join(':');
      const photo = String(u.photo || '');
      return `<div><span>${photo.startsWith('data:image/') ? `<img src="${esc(photo)}" alt="">` : esc([...String(u.name || '?')][0])}</span>
        <b>${esc(u.name)}</b>${esc(u.studying.subject)}<small>${clock}</small></div>`;
    }).join('') || 'এই মুহূর্তে কোনো বন্ধু পড়ছে না।';
    if ($('liveList').innerHTML !== html) $('liveList').innerHTML = html;
  }, 1000);
}));

/* ===== সেটিংস: ওপরে ডান কোণার গিয়ার ===== */
document.addEventListener('DOMContentLoaded', () => setTimeout(() => {
  const me = $('me'), seg = me?.querySelector('.p-seg');
  if (!seg) return;
  seg.style.setProperty('display', 'none', 'important');
  me.style.position = 'relative';
  me.insertAdjacentHTML('afterbegin', '<button id="gear" aria-label="মেন্যু">☰</button>');
  document.head.insertAdjacentHTML('beforeend', `<style>
html body #me #gear { position:absolute; top:-60px; right:0; width:44px; height:44px; margin:0; padding:0; border:1px solid #e5e7eb; border-radius:50%; background:#fff !important; color:#111 !important; font-size:22px; z-index:5; }
#me.sets > .p-head { display:none !important; }
</style>`);
  // সেটিংস খোলা থাকলে ওপরে "Setting" দেখাবে
  document.addEventListener('click', () => setTimeout(() => {
    const title = document.querySelector('header.top');
    if (title) title.textContent = me.classList.contains('sets') && me.offsetParent ? 'Setting' : $('home')?.classList.contains('on') ? 'Timer' : 'FocusNest';
  }));
  $('gear').onclick = () => {
    const open = me.classList.toggle('sets');
    seg.querySelector(`[data-p="${open ? 1 : 0}"]`).click();
    $('gear').textContent = open ? '✕' : '☰';
    $('gear').setAttribute('aria-label', open ? 'বন্ধ করুন' : 'সেটিংস');
    scrollTo(0, 0);
  };
}));
