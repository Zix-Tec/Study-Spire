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
#msgs { max-height:260px; overflow-y:auto; margin-bottom:8px; }
#msgs p { padding:6px 10px; margin:4px 0; background:#374151; border-radius:8px; overflow-wrap:anywhere; }
#msgs p.mine { background:#0f766e; text-align:right; }
</style>`);
document.querySelector('.controls').insertAdjacentHTML('afterend', `<div id="social">
  <button class="wide green" id="login">Google দিয়ে লগইন করুন</button>
  <div id="inside" hidden>
    <div class="item"><span id="who"></span><button class="gray" id="logout">লগআউট</button></div>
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
  const studying = data.running ? { subject: data.running.subject, since: data.running.start } : null;
  const profile = { name: myName(), level: data.level, week, seconds, studying };
  if (JSON.stringify(profile) !== lastSync) {
    await db.doc(`users/${me.uid}`).set(profile);
    lastSync = JSON.stringify(profile);
  }
}

async function board() {
  if (!me) return;
  const ids = [me.uid, ...pairs.filter(p => p.status === 'accepted').map(other)];
  const docs = await Promise.all(ids.map(id => db.doc(`users/${id}`).get()));
  const live = docs.slice(1).filter(d => d.exists).map(d => d.data())
    .filter(u => u.studying && Date.now() - u.studying.since < 6 * 3600000);
  document.querySelectorAll('.whoList').forEach(el => el.innerHTML = live.map(u =>
    `<div class="person"><b>${esc(u.name[0] || '?')}</b>${esc(u.name)}<br><small>${esc(u.studying.subject)}</small></div>`).join('') || 'এখন কোনো বন্ধু পড়ছে না।');
  const week = dayKey(weekStart());
  $('board').innerHTML = docs.filter(d => d.exists).map(d => d.data())
    .map(u => ({ ...u, seconds: u.week === week ? u.seconds : 0 }))
    .sort((a, b) => b.seconds - a.seconds)
    .map((u, i) => `<div class="item"><span>${i + 1}. ${esc(u.name)} (${esc(u.level)})</span><b>${duration(u.seconds)}</b></div>`).join('');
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
  $('login').hidden = !!user;
  $('inside').hidden = !user;
  if (!user) return;
  $('who').textContent = myName();
  try { await sync(); } catch (e) { fail(e); }
  stopPairs = db.collection('pairs').where('members', 'array-contains', user.uid).onSnapshot(s => {
    pairs = s.docs.map(d => ({ id: d.id, ...d.data() }));
    showFriends();
    board().catch(fail);
  }, fail);
});

setInterval(() => sync().catch(console.error), 5000);
setInterval(() => board().catch(console.error), 30000);
