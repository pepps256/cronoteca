// Account e dati nel cloud (Firebase). Si carica solo se firebase-config.js contiene un
// progetto: senza, Cronoteca resta com'è, tutto sul telefono.
//
// Cosa c'è nel database (Firestore), le regole stanno in firestore.rules:
//   users/{uid}                 i dati dell'app (lo stesso contenuto del backup), nome, codice amico
//   users/{uid}/friends/{fid}   gli amici, scritti da entrambi i lati
//   profiles/{uid}              il nome, leggibile da sé e dagli amici
//   codes/{codice}              codice amico → uid
//   scores/{uid}                punteggi delle sfide di oggi degli ultimi giorni, leggibili dagli amici
import { initializeApp } from './vendor/firebase/firebase-app.js';
import {
  initializeAuth, indexedDBLocalPersistence, browserLocalPersistence, browserPopupRedirectResolver,
  GoogleAuthProvider, signInWithPopup, signInWithRedirect, getRedirectResult,
  signInWithEmailAndPassword, createUserWithEmailAndPassword, sendPasswordResetEmail,
  updateProfile, signOut as fbSignOut, deleteUser, onAuthStateChanged
} from './vendor/firebase/firebase-auth.js';
import {
  getFirestore, doc, getDoc, setDoc, deleteDoc, collection, getDocs, writeBatch, serverTimestamp
} from './vendor/firebase/firebase-firestore-lite.js';

const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // niente 0/O e 1/I
const SCORE_DAYS = 14;
const MAX_FRIENDS = 50;

export function createCloud(config){
  const app = initializeApp(config);
  const auth = initializeAuth(app, {
    persistence: [indexedDBLocalPersistence, browserLocalPersistence],
    popupRedirectResolver: browserPopupRedirectResolver
  });
  auth.languageCode = 'it';
  const db = getFirestore(app);
  let user = null;
  // chi rientra da un accesso con reindirizzamento (quando il popup non si può aprire)
  getRedirectResult(auth).catch(() => {});

  const me = () => { if (!user) throw Object.assign(new Error('Serve l\'accesso'), { code: 'cronoteca/no-user' }); return user; };
  const nameOf = u => (u.displayName || (u.email || '').split('@')[0] || 'Viaggiatore').slice(0, 40);

  async function ensureCode(uid, current){
    if (current) return current;
    for (let i = 0; i < 6; i++){
      let code = '';
      const rnd = crypto.getRandomValues(new Uint32Array(6));
      for (const n of rnd) code += CODE_CHARS[n % CODE_CHARS.length];
      try {
        // se il codice c'è già la creazione è rifiutata dalle regole: se ne prova un altro
        await setDoc(doc(db, 'codes', code), { uid });
        await setDoc(doc(db, 'users', uid), { code }, { merge: true });
        return code;
      } catch (e) { if (i === 5) throw e; }
    }
  }

  return {
    onUser(cb){
      return onAuthStateChanged(auth, (u) => {
        user = u;
        cb(u ? { uid: u.uid, name: nameOf(u), email: u.email || '' } : null);
      });
    },
    async signInGoogle(){
      const provider = new GoogleAuthProvider();
      provider.setCustomParameters({ prompt: 'select_account' });
      try { await signInWithPopup(auth, provider); }
      catch (e) {
        // un'app installata o un browser che blocca i popup: si va alla pagina di Google e si torna
        if (e.code === 'auth/popup-blocked' || e.code === 'auth/operation-not-supported-in-this-environment') await signInWithRedirect(auth, provider);
        else throw e;
      }
    },
    signInEmail: (email, password) => signInWithEmailAndPassword(auth, email, password),
    async signUpEmail(name, email, password){
      const cred = await createUserWithEmailAndPassword(auth, email, password);
      if (name) await updateProfile(cred.user, { displayName: name.slice(0, 40) });
      user = cred.user;
    },
    resetPassword: (email) => sendPasswordResetEmail(auth, email),
    signOut: () => fbSignOut(auth),

    // i dati dell'app, come nel backup
    async loadData(){
      const u = me();
      const snap = await getDoc(doc(db, 'users', u.uid));
      if (!snap.exists()) return { data: null, code: null, name: null };
      const v = snap.data();
      let data = null;
      try { data = v.data ? JSON.parse(v.data) : null; } catch (e) { data = null; }
      return { data, code: v.code || null, name: v.name || null };
    },
    async saveData(data){
      const u = me();
      await setDoc(doc(db, 'users', u.uid), { data: JSON.stringify(data), updatedAt: serverTimestamp() }, { merge: true });
    },

    // nome visibile agli amici e codice per farsi aggiungere
    async setupProfile(name){
      const u = me();
      const snap = await getDoc(doc(db, 'users', u.uid));
      const v = snap.exists() ? snap.data() : {};
      const finalName = (v.name || name || nameOf(u)).slice(0, 40);
      if (v.name !== finalName) await setDoc(doc(db, 'users', u.uid), { name: finalName }, { merge: true });
      await setDoc(doc(db, 'profiles', u.uid), { name: finalName });
      const code = await ensureCode(u.uid, v.code);
      return { name: finalName, code };
    },
    async rename(name){
      const u = me();
      const clean = String(name || '').trim().slice(0, 40);
      if (!clean) return;
      await setDoc(doc(db, 'users', u.uid), { name: clean }, { merge: true });
      await setDoc(doc(db, 'profiles', u.uid), { name: clean });
      await updateProfile(u, { displayName: clean }).catch(() => {});
    },

    // amici: chi aggiunge un codice diventa amico in entrambe le direzioni
    async addFriend(code){
      const u = me();
      const clean = String(code || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
      const snap = await getDoc(doc(db, 'codes', clean));
      if (!snap.exists()) return { status: 'unknown' };
      const fid = snap.data().uid;
      if (fid === u.uid) return { status: 'self' };
      const list = await getDocs(collection(db, 'users', u.uid, 'friends'));
      if (list.docs.some(d => d.id === fid)) return { status: 'already', name: await this.friendName(fid) };
      if (list.size >= MAX_FRIENDS) return { status: 'full' };
      const batch = writeBatch(db);
      batch.set(doc(db, 'users', u.uid, 'friends', fid), { since: serverTimestamp() });
      batch.set(doc(db, 'users', fid, 'friends', u.uid), { since: serverTimestamp() });
      await batch.commit();
      return { status: 'added', name: await this.friendName(fid) };
    },
    async friendName(fid){
      try { const p = await getDoc(doc(db, 'profiles', fid)); return p.exists() ? p.data().name : 'Un amico'; }
      catch (e) { return 'Un amico'; }
    },
    async removeFriend(fid){
      const u = me();
      const batch = writeBatch(db);
      batch.delete(doc(db, 'users', u.uid, 'friends', fid));
      batch.delete(doc(db, 'users', fid, 'friends', u.uid));
      await batch.commit();
    },

    // punteggi delle sfide di oggi: si tengono gli ultimi giorni
    async saveScores(name, days){
      const u = me();
      const keys = Object.keys(days).sort().slice(-SCORE_DAYS);
      const kept = {};
      keys.forEach(k => { kept[k] = days[k]; });
      await setDoc(doc(db, 'scores', u.uid), { name: String(name || '').slice(0, 40), days: kept });
    },
    // la classifica di un giorno: io e i miei amici
    async leaderboard(date){
      const u = me();
      const list = await getDocs(collection(db, 'users', u.uid, 'friends'));
      const ids = [u.uid, ...list.docs.map(d => d.id)];
      const rows = await Promise.all(ids.map(async (id) => {
        try {
          const s = await getDoc(doc(db, 'scores', id));
          const v = s.exists() ? s.data() : {};
          const name = v.name || (id === u.uid ? nameOf(u) : await this.friendName(id));
          return { uid: id, me: id === u.uid, name, scores: (v.days && v.days[date]) || {} };
        } catch (e) { return { uid: id, me: id === u.uid, name: 'Un amico', scores: {} }; }
      }));
      return rows;
    },

    // eliminare l'account toglie tutto: dati, amicizie, punteggi, codice, profilo e accesso
    async deleteAccount(){
      const u = me();
      // Firebase chiede un accesso recente per eliminare l'account: lo si controlla prima di
      // cancellare i dati, così non si resta con un account vuoto ma ancora attivo
      const last = Date.parse(u.metadata && u.metadata.lastSignInTime || '') || 0;
      if (Date.now() - last > 4 * 60 * 1000) throw Object.assign(new Error('Accesso non recente'), { code: 'auth/requires-recent-login' });
      const snap = await getDoc(doc(db, 'users', u.uid));
      const code = snap.exists() ? snap.data().code : null;
      const friends = await getDocs(collection(db, 'users', u.uid, 'friends'));
      const batch = writeBatch(db);
      friends.docs.forEach(d => {
        batch.delete(doc(db, 'users', u.uid, 'friends', d.id));
        batch.delete(doc(db, 'users', d.id, 'friends', u.uid));
      });
      batch.delete(doc(db, 'scores', u.uid));
      batch.delete(doc(db, 'profiles', u.uid));
      if (code) batch.delete(doc(db, 'codes', code));
      batch.delete(doc(db, 'users', u.uid));
      await batch.commit();
      await deleteUser(u);
    }
  };
}
