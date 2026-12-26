// Raven's memory: what the signed-in person's phone overheard, and the notes drawn from it. Their eyes only
// (see /firestore.rules). Anything past its 30 days is removed when the page opens. Text is never treated as HTML.
import { cloud, storage, onUser, askSignIn, str } from './cloud.js';

const $ = id => document.getElementById(id);
const when = new Intl.DateTimeFormat(undefined, { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
let stop = [], lines = [];

$('signin').onclick = () => askSignIn();
$('search').oninput = $('kind').onchange = () => drawLines();
const LABEL = { tv: 'TV', me: 'My conversation', room: 'Other people', unsure: 'Not sure' };

onUser(async user => {
  stop.forEach(f => f());
  stop = [];
  lines = [];
  $('content').hidden = !user;
  $('signin').hidden = Boolean(user);
  $('status').textContent = user ? 'Loading...' : 'Sign in to see your memory.';
  if (!user) return;
  const c = await cloud();
  const { F, db } = c;
  const of = name => F.collection(db, 'users', user.uid, name);
  const failed = e => { console.warn('Memory:', e); $('status').textContent = 'Could not load. Try again.'; };

  async function removeAll(docs) {
    for (let i = 0; i < docs.length; i += 400) {
      const batch = F.writeBatch(db);
      docs.slice(i, i + 400).forEach(d => batch.delete(d.ref));
      await batch.commit();
    }
  }

  showMedia(user.uid).catch(e => { console.warn('Media:', e); $('media').textContent = 'Could not load your photos and videos.'; });

  try {
    for (const name of ['overheard', 'insights']) {
      await removeAll((await F.getDocs(F.query(of(name), F.where('expireAt', '<', F.Timestamp.now())))).docs);
    }
  } catch (e) { failed(e); }

  let listening = () => {};
  stop.push(() => listening());
  const listen = () => {
    listening();
    const day = $('day').value;
    const range = [];
    if (day) {
      const from = new Date(day + 'T00:00');
      const to = new Date(from);
      to.setDate(to.getDate() + 1);
      range.push(F.where('at', '>=', from), F.where('at', '<', to));
    }
    listening = F.onSnapshot(F.query(of('overheard'), ...range, F.orderBy('at', 'desc'), F.limit(2000)), snap => {
      lines = snap.docs.map(d => ({ ref: d.ref, text: str(d.data().text, 500), at: d.data().at?.toDate(), kind: str(d.data().kind, 10), title: str(d.data().title, 120) }));
      $('status').textContent = lines.length ? '' : day ? 'Nothing heard that day.' : 'Nothing yet. Connect this account in the Android app, under Settings.';
      drawLines();
    }, failed);
  };
  $('day').onchange = listen;
  listen();

  stop.push(F.onSnapshot(F.query(of('insights'), F.orderBy('at', 'desc'), F.limit(30)), snap => {
    $('insights').replaceChildren(...snap.docs.map(d => row('div', str(d.data().text, 4000), d.data().at?.toDate(), () => F.deleteDoc(d.ref))));
    if (snap.empty) $('insights').textContent = 'None yet. They appear once enough has been heard.';
  }, failed));

  $('wipe').onclick = async () => {
    if (!confirm('Delete everything overheard and every insight from this website? This cannot be undone.')) return;
    try {
      for (const name of ['overheard', 'insights']) await removeAll((await F.getDocs(of(name))).docs);
    } catch (e) { failed(e); }
  };
  removeLine = ref => F.deleteDoc(ref);
});

let removeLine = () => {};

async function showMedia(uid) {
  const { S, storage: box } = await storage();
  const { items } = await S.listAll(S.ref(box, `users/${uid}/media`));
  const cards = await Promise.all(items.sort((a, b) => b.name.localeCompare(a.name)).map(async item => {
    const url = await S.getDownloadURL(item);
    const video = item.name.endsWith('.mp4');
    const card = document.createElement('figure');
    const view = Object.assign(document.createElement(video ? 'video' : 'img'), video ? { src: url, controls: true, preload: 'metadata' } : { src: url, alt: 'Saved photo', loading: 'lazy' });
    const del = Object.assign(document.createElement('button'), { type: 'button', className: 'del', textContent: 'Delete' });
    del.onclick = async () => {
      if (!confirm('Delete this for good?')) return;
      await S.deleteObject(item);
      card.remove();
    };
    const note = document.createElement('figcaption');
    note.append(when.format(new Date(parseInt(item.name, 10))), ' ', del);
    card.append(view, note);
    return card;
  }));
  $('media').replaceChildren(...cards);
  if (!cards.length) $('media').textContent = 'Nothing saved. Say "Raven, keep a photo of this".';
}

function row(tag, text, at, remove) {
  const li = Object.assign(document.createElement(tag), { className: 'note' });
  const time = Object.assign(document.createElement('time'), { textContent: at ? when.format(at) : '' });
  const said = Object.assign(document.createElement('span'), { className: 'said', textContent: text });
  const del = Object.assign(document.createElement('button'), { type: 'button', className: 'del', textContent: 'Delete' });
  del.onclick = () => remove();
  li.append(time, said, del);
  return li;
}

function drawLines() {
  const q = $('search').value.trim().toLowerCase();
  const kind = $('kind').value;
  const shown = lines.filter(l => (!kind || l.kind === kind) && (!q || `${l.text} ${l.title}`.toLowerCase().includes(q)));
  $('lines').replaceChildren(...shown.map(l => {
    const label = LABEL[l.kind] ? `[${LABEL[l.kind]}${l.title ? ': ' + l.title : ''}] ` : '';
    return row('li', label + l.text, l.at, () => removeLine(l.ref));
  }));
}
