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
