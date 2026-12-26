// /firestore.rules against the Firestore emulator. Run from this folder: npm install, then npm test
// (needs Java and the Firebase CLI; `firebase emulators:exec` starts and stops the emulator).
import test, { before, after, beforeEach } from 'node:test';
import { readFileSync } from 'node:fs';
import { initializeTestEnvironment, assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import {
  query, where, orderBy, limit, Timestamp, addDoc,
  doc, getDoc, getDocs, setDoc, updateDoc, deleteDoc, writeBatch, collection, collectionGroup, serverTimestamp, increment,
} from 'firebase/firestore';
import { Wallet } from '../screen-buddy-starter/web/js/billing.js';

const ADMIN = { email: 'demarkuswilsone@gmail.com', email_verified: true };
let env;

before(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-screenbuddy',
    firestore: { rules: readFileSync(new URL('../firestore.rules', import.meta.url), 'utf8') },
  });
});
after(() => env?.cleanup());
beforeEach(() => env.clearFirestore());

const as = (uid, claims = {}) => env.authenticatedContext(uid, claims).firestore();
const anon = () => env.unauthenticatedContext().firestore();
const admin = () => as('owner', ADMIN);

const character = (extra = {}) => ({
  name: 'Dance Queen', videoUrl: 'https://www.tiktok.com/@kiah/video/1', platform: 'TikTok', creatorName: 'Kiah',
  creatorLink: 'https://www.tiktok.com/@kiah', status: 'queued', runs: 1, disabled: false,
  createdAt: serverTimestamp(), updatedAt: serverTimestamp(), ...extra,
});

async function walletOf(db, uid) {
  const s = await getDoc(doc(db, 'users', uid, 'wallet', 'main'));
  return { w: new Wallet(s.exists() ? s.data() : {}), raw: s.exists() ? s.data() : null };
}
const walletDoc = (w, extra = {}) => ({ ...w.toJSON(), updatedAt: serverTimestamp(), ...extra });

/** What the dashboard does: spend one buddy with the engine and create the character in the same write. */
async function make(db, uid, cid, fields = {}) {
  const { w } = await walletOf(db, uid);
  w.startCreation(cid, Date.now());
  const b = writeBatch(db);
  b.set(doc(db, 'users', uid, 'wallet', 'main'), walletDoc(w));
  b.set(doc(db, 'users', uid, 'characters', cid), character(fields));
  return b.commit();
}

async function pay(db, uid, productId, id = `dev-${productId}-${Math.random().toString(36).slice(2)}`) {
  const { w } = await walletOf(db, uid);
  const p = w.product(productId);
  w.applyPayment({ id, productId, amountCents: p.priceCents, currency: 'USD', status: 'COMPLETED', at: Date.now() });
  return setDoc(doc(db, 'users', uid, 'wallet', 'main'), walletDoc(w, { lastPayment: id }));
}

const testPayments = on => env.withSecurityRulesDisabled(ctx => setDoc(doc(ctx.firestore(), 'config', 'site'), { clientReceipts: on }));

// ---- the free character and paying for more ------------------------------------------------------------------------

test('the first character is free, the second needs a credit', async () => {
  const alice = as('alice');
  await assertSucceeds(make(alice, 'alice', 'charOne1'));
  await assertFails(make(alice, 'alice', 'charTwo2'));
});

test('a character cannot be created without spending from the wallet', async () => {
  const alice = as('alice');
  await assertFails(setDoc(doc(alice, 'users', 'alice', 'characters', 'charOne1'), character()));
});

test('the free buddy cannot be reset and credits cannot be invented', async () => {
  const alice = as('alice');
  await assertSucceeds(make(alice, 'alice', 'charOne1'));
  const { w } = await walletOf(alice, 'alice');
  await assertFails(setDoc(doc(alice, 'users', 'alice', 'wallet', 'main'), walletDoc(new Wallet({ ...w.toJSON(), freeUsed: 0 }))));
  await assertFails(setDoc(doc(alice, 'users', 'alice', 'wallet', 'main'), walletDoc(new Wallet({ ...w.toJSON(), credits: 5 }))));
});

test('client payments are refused unless test payments are switched on', async () => {
  const alice = as('alice');
  await assertFails(pay(alice, 'alice', 'pack5'));
  await testPayments(true);
  await assertSucceeds(pay(alice, 'alice', 'pack5'));
  const { w } = await walletOf(alice, 'alice');
  if (w.credits !== 5) throw new Error(`expected 5 credits, got ${w.credits}`);
});

test('a payment must add exactly what the product buys', async () => {
  await testPayments(true);
  const alice = as('alice');
  const w = new Wallet();
  w.applyPayment({ id: 'p1', productId: 'single', amountCents: 99, currency: 'USD', status: 'COMPLETED', at: Date.now() });
  const forged = { ...w.toJSON(), credits: 50 };
  await assertFails(setDoc(doc(alice, 'users', 'alice', 'wallet', 'main'), { ...forged, lastPayment: 'p1', updatedAt: serverTimestamp() }));
});

test('after buying, credits pay for more characters', async () => {
  await testPayments(true);
  const alice = as('alice');
  await assertSucceeds(make(alice, 'alice', 'charOne1'));
  await assertSucceeds(pay(alice, 'alice', 'single'));
  await assertSucceeds(make(alice, 'alice', 'charTwo2'));
  await assertFails(make(alice, 'alice', 'charThree3'));
});

test('the Creator plan pays for characters this month', async () => {
  await testPayments(true);
  const alice = as('alice');
  await assertSucceeds(pay(alice, 'alice', 'creator_monthly'));
  await assertSucceeds(make(alice, 'alice', 'charOne1'));     // plan first
  await assertSucceeds(make(alice, 'alice', 'charTwo2'));
  const { w } = await walletOf(alice, 'alice');
  if (w.balance(Date.now()).subscription.left !== 8 || w.freeUsed !== 0) throw new Error('plan allowance not spent');
});

test('a deleted character id cannot be recreated for free', async () => {
  const alice = as('alice');
  await assertSucceeds(make(alice, 'alice', 'charOne1'));
  await assertSucceeds(deleteDoc(doc(alice, 'users', 'alice', 'characters', 'charOne1')));
  await assertFails(setDoc(doc(alice, 'users', 'alice', 'characters', 'charOne1'), character()));
});

// ---- ownership and editing ------------------------------------------------------------------------------------------

test('characters are private to their owner (and the admin)', async () => {
  await assertSucceeds(make(as('alice'), 'alice', 'charOne1'));
  await assertSucceeds(getDoc(doc(as('alice'), 'users', 'alice', 'characters', 'charOne1')));
  await assertFails(getDoc(doc(as('bob'), 'users', 'alice', 'characters', 'charOne1')));
  await assertFails(getDoc(doc(anon(), 'users', 'alice', 'characters', 'charOne1')));
  await assertFails(getDocs(collectionGroup(as('bob'), 'characters')));
  await assertSucceeds(getDocs(collectionGroup(admin(), 'characters')));
  await assertFails(make(as('bob'), 'alice', 'charBob01'));
});

test('the video can never be replaced; name and creator link can be edited', async () => {
  const alice = as('alice');
  await assertSucceeds(make(alice, 'alice', 'charOne1'));
  const ref = doc(alice, 'users', 'alice', 'characters', 'charOne1');
  await assertFails(updateDoc(ref, { videoUrl: 'https://youtu.be/other', updatedAt: serverTimestamp() }));
  await assertSucceeds(updateDoc(ref, { name: 'New Name', creatorLink: 'https://instagram.com/kiah', updatedAt: serverTimestamp() }));
  await assertFails(updateDoc(ref, { disabled: false, status: 'ready', updatedAt: serverTimestamp() }));
});

test('three free re-dos, only after it is ready or failed', async () => {
  const alice = as('alice');
  await assertSucceeds(make(alice, 'alice', 'charOne1'));
  const ref = doc(alice, 'users', 'alice', 'characters', 'charOne1');
  const redo = runs => updateDoc(ref, { status: 'queued', runs, updatedAt: serverTimestamp() });
  await assertFails(redo(2));                                  // still queued
  const finish = () => env.withSecurityRulesDisabled(ctx => updateDoc(doc(ctx.firestore(), 'users', 'alice', 'characters', 'charOne1'), { status: 'ready' }));
  for (const runs of [2, 3, 4]) { await finish(); await assertSucceeds(redo(runs)); }
  await finish();
  await assertFails(redo(5));
});

test('profiles: own only, and the chosen buddy can be saved', async () => {
  const alice = as('alice');
  await assertSucceeds(setDoc(doc(alice, 'users', 'alice'), { displayName: 'Alice', photoURL: '', createdAt: serverTimestamp(), updatedAt: serverTimestamp() }));
  await assertSucceeds(updateDoc(doc(alice, 'users', 'alice'), { buddyId: 'kiah', updatedAt: serverTimestamp() }));
  await assertFails(getDoc(doc(as('bob'), 'users', 'alice')));
});

test('favorites belong to their owner', async () => {
  const ref = db => doc(db, 'users', 'alice', 'favorites', 'tiktok-com-kiah');
  const fav = { name: 'Kiah', link: 'https://www.tiktok.com/@kiah', createdAt: serverTimestamp() };
  await assertSucceeds(setDoc(ref(as('alice')), fav));
  await assertFails(setDoc(ref(as('bob')), fav));
  await assertFails(getDoc(ref(as('bob'))));
  await assertFails(setDoc(ref(as('alice')), { ...fav, link: 'javascript:alert(1)' }));
});

// ---- admin ------------------------------------------------------------------------------------------------------------

test('only the admin account changes the collection and site settings', async () => {
  const site = { featured: 'kiah', clientReceipts: false, updatedAt: serverTimestamp() };
  await assertSucceeds(setDoc(doc(admin(), 'config', 'site'), site));
  await assertFails(setDoc(doc(as('alice'), 'config', 'site'), site));
  await assertFails(setDoc(doc(as('fake', { email: ADMIN.email, email_verified: false }), 'config', 'site'), site));
  await assertSucceeds(getDoc(doc(anon(), 'config', 'site')));

  const buddy = { name: 'Puppy Love', creatorName: 'Kiah', creatorLink: 'https://www.tiktok.com/@kiah', hidden: true, updatedAt: serverTimestamp() };
  await assertSucceeds(setDoc(doc(admin(), 'buddies', 'kiah'), buddy));
  await assertFails(setDoc(doc(as('alice'), 'buddies', 'kiah'), buddy));
  await assertSucceeds(getDoc(doc(anon(), 'buddies', 'kiah')));
});

test('the admin can switch off anyone\'s character; the owner cannot switch it back on', async () => {
  await assertSucceeds(make(as('alice'), 'alice', 'charOne1'));
  await assertSucceeds(updateDoc(doc(admin(), 'users', 'alice', 'characters', 'charOne1'), { disabled: true, updatedAt: serverTimestamp() }));
  await assertFails(updateDoc(doc(as('alice'), 'users', 'alice', 'characters', 'charOne1'), { disabled: false, updatedAt: serverTimestamp() }));
  await assertFails(updateDoc(doc(admin(), 'users', 'alice', 'characters', 'charOne1'), { videoUrl: 'https://youtu.be/x', updatedAt: serverTimestamp() }));
});

// ---- stats ------------------------------------------------------------------------------------------------------------

test('stats: small increments from anyone, readable only by the admin', async () => {
  const add = (db, key, selections, seconds) => setDoc(doc(db, 'stats', key),
    { selections: increment(selections), seconds: increment(seconds), updatedAt: serverTimestamp() }, { merge: true });
  await assertSucceeds(add(anon(), 'kiah', 1, 60));
  await assertSucceeds(add(as('alice'), 'kiah', 0, 900));
  await assertFails(add(anon(), 'kiah', 0, 901));
  await assertFails(add(anon(), 'kiah', 11, 0));
  await assertFails(add(anon(), 'kiah', -1, 0));
  await assertSucceeds(add(as('alice'), 'alice__charOne1', 1, 5));
  await assertFails(add(as('bob'), 'alice__charOne1', 1, 5));
  await assertFails(getDoc(doc(as('alice'), 'stats', 'kiah')));
  await assertSucceeds(getDocs(collection(admin(), 'stats')));
});

// ---- visits, admin jobs, cloud catalog -------------------------------------------------------------------------------

test('visits: one view per write from anyone, readable only by the admin', async () => {
  const visit = (db, day, unique) => setDoc(doc(db, 'visits', day),
    { views: increment(1), uniques: increment(unique ? 1 : 0), updatedAt: serverTimestamp() }, { merge: true });
  await assertSucceeds(visit(anon(), '2026-11-08', true));
  await assertSucceeds(visit(as('alice'), '2026-11-08', false));
  await assertFails(setDoc(doc(anon(), 'visits', '2026-11-08'), { views: increment(5), uniques: increment(0), updatedAt: serverTimestamp() }, { merge: true }));
  await assertFails(setDoc(doc(anon(), 'visits', '2026-11-08'), { views: increment(1), uniques: increment(2), updatedAt: serverTimestamp() }, { merge: true }));
  await assertFails(visit(anon(), 'yesterday', true));
  await assertFails(getDoc(doc(anon(), 'visits', '2026-11-08')));
  await assertSucceeds(getDocs(collection(admin(), 'visits')));
});

test('jobs: only the admin adds a buddy job; catalog is public to read, worker-only to write', async () => {
  const job = { name: 'New Buddy', creatorName: 'Someone', creatorLink: 'https://www.tiktok.com/@someone',
    videoUrl: 'https://www.tiktok.com/@someone/video/123', people: 2, quality: false, status: 'queued', createdAt: serverTimestamp() };
  await assertSucceeds(setDoc(doc(admin(), 'jobs', 'jobOne01'), job));
  await assertFails(setDoc(doc(as('alice'), 'jobs', 'jobTwo02'), job));
  await assertFails(setDoc(doc(admin(), 'jobs', 'jobThree'), { ...job, status: 'ready' }));
  await assertFails(setDoc(doc(admin(), 'jobs', 'jobFour4'), { ...job, people: 9 }));
  const { videoUrl, ...uploaded } = job;
  await assertSucceeds(setDoc(doc(admin(), 'jobs', 'jobFive5'), { ...uploaded, storagePath: 'uploads/admin/jobFive5/video.mp4' }));
  await assertFails(setDoc(doc(admin(), 'jobs', 'jobSix66'), { ...uploaded, storagePath: 'uploads/admin/other/video.mp4' }));
  await assertFails(getDoc(doc(as('alice'), 'jobs', 'jobOne01')));
  await assertSucceeds(getDoc(doc(anon(), 'catalog', 'any-buddy')));
  await assertFails(setDoc(doc(admin(), 'catalog', 'any-buddy'), { name: 'x' }));
});

// ---- RAVEN-1 garage build ------------------------------------------------------------------------------------------

const robot = (extra = {}) => ({ head: 'h-pulse', torso: 't-core', arms: 'a-servo', legs: 'l-tread', updatedAt: serverTimestamp(), ...extra });

test('robot build: only the owner reads and saves it, with real part ids', async () => {
  const me = as('alice');
  await assertSucceeds(setDoc(doc(me, 'users', 'alice', 'robot', 'main'), robot()));
  await assertSucceeds(setDoc(doc(me, 'users', 'alice', 'robot', 'main'), robot({ legs: 'l-strid' })));
  await assertSucceeds(getDoc(doc(me, 'users', 'alice', 'robot', 'main')));
  await assertFails(getDoc(doc(as('bob'), 'users', 'alice', 'robot', 'main')));
  await assertFails(getDoc(doc(anon(), 'users', 'alice', 'robot', 'main')));
  await assertFails(setDoc(doc(as('bob'), 'users', 'alice', 'robot', 'main'), robot()));
  await assertFails(setDoc(doc(anon(), 'users', 'alice', 'robot', 'main'), robot()));
});

test('robot build: unknown fields, wrong slots, bad ids, other documents and deletes are refused', async () => {
  const me = as('alice');
  await assertFails(setDoc(doc(me, 'users', 'alice', 'robot', 'main'), robot({ power: 999 })));
  await assertFails(setDoc(doc(me, 'users', 'alice', 'robot', 'main'), robot({ head: 't-core' })));
  await assertFails(setDoc(doc(me, 'users', 'alice', 'robot', 'main'), robot({ legs: 'l-<script>' })));
  await assertFails(setDoc(doc(me, 'users', 'alice', 'robot', 'main'), robot({ arms: 42 })));
  await assertFails(setDoc(doc(me, 'users', 'alice', 'robot', 'main'), robot({ updatedAt: new Date(0) })));
  await assertFails(setDoc(doc(me, 'users', 'alice', 'robot', 'other'), robot()));
  await assertSucceeds(setDoc(doc(me, 'users', 'alice', 'robot', 'main'), robot()));
  await assertFails(deleteDoc(doc(me, 'users', 'alice', 'robot', 'main')));
});

// ---- Mothership lobby ----------------------------------------------------------------------------------------------

const withProfile = (uid, displayName) => env.withSecurityRulesDisabled(ctx => setDoc(doc(ctx.firestore(), 'users', uid), { displayName, photoURL: '' }));
const player = (extra = {}) => ({ name: 'Alice', x: 300, y: 120, z: 0, face: 1, aim: 0, fl: 0, hue: 40, wave: 0, punch: 0, hp: 100, kills: 0, by: '', head: 'h-pulse', torso: 't-core', arms: 'a-servo', legs: 'l-tread', t: serverTimestamp(), ...extra });
const lobbyPlayer = (db, uid) => doc(db, 'lobbies', 'main', 'players', uid);

test('lobby: players need to be signed in, and only write their own spot', async () => {
  await withProfile('alice', 'Alice');
  await assertSucceeds(setDoc(lobbyPlayer(as('alice'), 'alice'), player()));
  await assertFails(setDoc(lobbyPlayer(anon(), 'alice'), player()));
  await assertFails(setDoc(lobbyPlayer(as('bob'), 'alice'), player()));
  await assertFails(getDocs(collection(anon(), 'lobbies', 'main', 'players')));
  await assertSucceeds(getDocs(collection(as('bob'), 'lobbies', 'main', 'players')));
  await assertFails(setDoc(doc(as('alice'), 'lobbies', 'other', 'players', 'alice'), player()));
});

test('lobby: the name comes from the profile and cannot be changed or faked', async () => {
  await withProfile('alice', 'Alice');
  await assertFails(setDoc(lobbyPlayer(as('alice'), 'alice'), player({ name: 'Admin' })));
  await assertSucceeds(setDoc(lobbyPlayer(as('alice'), 'alice'), player()));
  await assertFails(updateDoc(lobbyPlayer(as('alice'), 'alice'), { name: 'Admin', t: serverTimestamp() }));
  await assertSucceeds(updateDoc(lobbyPlayer(as('alice'), 'alice'), { x: 310, y: 118, z: 40, aim: -20, fl: 90, face: -1, wave: 1, punch: 2, hp: 80, kills: 1, by: '', t: serverTimestamp() }));
});

test('lobby: position, build and heartbeat values are checked', async () => {
  await withProfile('alice', 'Alice');
  for (const bad of [{ x: 5000 }, { y: -4 }, { z: 999 }, { aim: 90 }, { fl: 400 }, { hp: 5000 }, { hp: 1.5 }, { kills: -1 }, { punch: 'x' }, { by: 'u'.repeat(129) }, { face: 0 }, { hue: 400 }, { wave: -1 }, { head: 't-core' }, { legs: '<b>' }, { extra: 1 }, { t: new Date(0) }]) {
    await assertFails(setDoc(lobbyPlayer(as('alice'), 'alice'), player(bad)));
  }
  await assertSucceeds(setDoc(lobbyPlayer(as('alice'), 'alice'), player()));
});

test('lobby: leaving deletes your own spot only; the page query for recent players works', async () => {
  await withProfile('alice', 'Alice'); await withProfile('bob', 'Bob');
  await assertSucceeds(setDoc(lobbyPlayer(as('alice'), 'alice'), player()));
  await assertSucceeds(setDoc(lobbyPlayer(as('bob'), 'bob'), player({ name: 'Bob' })));
  const recent = query(collection(as('alice'), 'lobbies', 'main', 'players'), where('t', '>', Timestamp.fromMillis(Date.now() - 60000)));
  await assertSucceeds(getDocs(recent));
  await assertFails(deleteDoc(lobbyPlayer(as('alice'), 'bob')));
  await assertSucceeds(deleteDoc(lobbyPlayer(as('alice'), 'alice')));
});

test('lobby chat: signed in, your own profile name, 1 to 200 characters, no edits', async () => {
  await withProfile('alice', 'Alice');
  const line = (extra = {}) => ({ uid: 'alice', name: 'Alice', text: 'hello', createdAt: serverTimestamp(), ...extra });
  const chat = db => collection(db, 'lobbies', 'main', 'chat');
  await assertSucceeds(addDoc(chat(as('alice')), line()));
  await assertFails(addDoc(chat(anon()), line()));
  await assertFails(addDoc(chat(as('alice')), line({ uid: 'bob' })));
  await assertFails(addDoc(chat(as('alice')), line({ name: 'Admin' })));
  await assertFails(addDoc(chat(as('alice')), line({ text: '' })));
  await assertFails(addDoc(chat(as('alice')), line({ text: 'x'.repeat(201) })));
  await assertSucceeds(addDoc(chat(as('alice')), line({ text: 'x'.repeat(200) })));
  await assertFails(addDoc(chat(as('alice')), line({ createdAt: new Date(0) })));
  const feed = query(chat(as('bob')), orderBy('createdAt', 'desc'), limit(40));
  const snap = await assertSucceeds(getDocs(feed));
  await assertFails(updateDoc(snap.docs[0].ref, { text: 'edited' }));
  await assertFails(deleteDoc(snap.docs[0].ref));
  await assertSucceeds(deleteDoc(doc(admin(), 'lobbies', 'main', 'chat', snap.docs[0].id)));
});

test('lobby fight actions: sender only, known kinds, sane numbers, no edits, sender or admin removes', async () => {
  const ev = (extra = {}) => ({ uid: 'alice', k: 's', x: 300, y: 120, dx: .8, dy: -.6, f: 0, createdAt: serverTimestamp(), ...extra });
  const fx = db => collection(db, 'lobbies', 'main', 'fx');
  await assertSucceeds(addDoc(fx(as('alice')), ev()));
  for (const k of ['b', 'p', 'h']) await assertSucceeds(addDoc(fx(as('alice')), ev({ k })));
  await assertFails(addDoc(fx(anon()), ev()));
  await assertFails(addDoc(fx(as('alice')), ev({ uid: 'bob' })));
  for (const bad of [{ k: 'x' }, { dx: 5 }, { f: 2 }, { x: 9999 }, { extra: 1 }, { createdAt: new Date(0) }]) await assertFails(addDoc(fx(as('alice')), ev(bad)));
  await assertSucceeds(getDocs(fx(as('bob'))));
  await assertFails(getDocs(fx(anon())));
  const snap = await getDocs(fx(as('bob')));
  await assertFails(updateDoc(snap.docs[0].ref, { k: 'p' }));
  await assertFails(deleteDoc(doc(as('bob'), 'lobbies', 'main', 'fx', snap.docs[0].id)));
  await assertSucceeds(deleteDoc(doc(as('alice'), 'lobbies', 'main', 'fx', snap.docs[0].id)));
  await assertSucceeds(deleteDoc(doc(admin(), 'lobbies', 'main', 'fx', snap.docs[1].id)));
});

test('Raven memory: only its owner, at most 30 days, known fields', async () => {
  const day = 86400000, now = Date.now();
  const note = (extra = {}) => ({ text: 'lunch on Friday', at: Timestamp.fromMillis(now), expireAt: Timestamp.fromMillis(now + 30 * day), ...extra });
  for (const kind of ['overheard', 'insights']) {
    const mine = db => doc(db, 'users', 'alice', kind, 'a1');
    await assertSucceeds(setDoc(mine(as('alice')), note()));
    await assertSucceeds(setDoc(mine(as('alice')), note({ text: 'edited' })));
    await assertSucceeds(getDoc(mine(as('alice'))));
    for (const other of [as('bob'), anon(), admin()]) {
      await assertFails(getDoc(mine(other)));
      await assertFails(setDoc(mine(other), note()));
      await assertFails(deleteDoc(mine(other)));
    }
    for (const bad of [{ text: '' }, { text: 'x'.repeat(4001) }, { expireAt: Timestamp.fromMillis(now + 31 * day) }, { at: Timestamp.fromMillis(now + 3 * day) }, { extra: 1 }]) {
      await assertFails(setDoc(mine(as('alice')), note(bad)));
    }
    await assertSucceeds(deleteDoc(mine(as('alice'))));
  }
  const line = doc(as('alice'), 'users', 'alice', 'overheard', 'a2');
  await assertSucceeds(setDoc(line, note({ kind: 'tv', title: 'The news' })));
  await assertFails(setDoc(line, note({ kind: 'other' })));
  await assertFails(setDoc(line, note({ title: 'x'.repeat(121) })));
  await assertFails(setDoc(doc(as('alice'), 'users', 'alice', 'insights', 'a2'), note({ kind: 'tv' })));
});
