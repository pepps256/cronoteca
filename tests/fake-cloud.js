// Un finto cloud.js per le prove: stessa interfaccia di quello vero, ma il «server» è un
// oggetto in localStorage ('__fakecloud'), così sopravvive ai ricaricamenti e la prova può
// prepararlo e leggerlo. Le prove lo servono al posto di cloud.js (vedi account.spec.js).
const KEY = '__fakecloud';
const load = () => Object.assign({ accounts: {}, current: null, users: {}, friends: {}, codes: {}, scores: {}, calls: [] },
  JSON.parse(localStorage.getItem(KEY) || '{}'));
const save = s => localStorage.setItem(KEY, JSON.stringify(s));
const err = code => Object.assign(new Error(code), { code });
const wait = () => new Promise(r => setTimeout(r, 30));

export function createCloud(){
  let listener = null;
  const userOf = s => {
    if (!s.current) return null;
    const a = Object.values(s.accounts).find(x => x.uid === s.current);
    return a ? { uid: a.uid, name: a.name || a.email.split('@')[0], email: a.email } : null;
  };
  const emit = () => { const u = userOf(load()); if (listener) setTimeout(() => listener(u), 0); };
  const me = s => { if (!s.current) throw err('cronoteca/no-user'); return s.current; };
  const log = (s, what) => { s.calls.push(what); };
  const newUid = s => 'u' + (Object.keys(s.accounts).length + 1) + '-' + Math.random().toString(36).slice(2, 6);
  const nameOf = (s, uid) => (s.users[uid] && s.users[uid].name) || 'Un amico';

  return {
    onUser(cb){ listener = cb; emit(); return () => { listener = null; }; },
    async signInGoogle(){
      await wait();
      const s = load();
      if (!s.accounts['google@prova.it']) s.accounts['google@prova.it'] = { uid: newUid(s), email: 'google@prova.it', password: null, name: 'Giulia' };
      s.current = s.accounts['google@prova.it'].uid; log(s, 'google'); save(s); emit();
    },
    async signInEmail(email, password){
      await wait();
      const s = load();
      const a = s.accounts[email];
      if (!/@/.test(email)) throw err('auth/invalid-email');
      if (!a || a.password !== password) throw err('auth/invalid-credential');
      s.current = a.uid; save(s); emit();
    },
    async signUpEmail(name, email, password){
      await wait();
      const s = load();
      if (!/@/.test(email)) throw err('auth/invalid-email');
      if ((password || '').length < 6) throw err('auth/weak-password');
      if (s.accounts[email]) throw err('auth/email-already-in-use');
      s.accounts[email] = { uid: newUid(s), email, password, name };
      s.current = s.accounts[email].uid; save(s); emit();
    },
    async resetPassword(email){ await wait(); const s = load(); log(s, 'reset:' + email); save(s); },
    async signOut(){ const s = load(); s.current = null; save(s); emit(); },

    async loadData(){
      const s = load(); const uid = me(s);
      const v = s.users[uid];
      return v ? { data: v.data ? JSON.parse(v.data) : null, code: v.code || null, name: v.name || null } : { data: null, code: null, name: null };
    },
    async saveData(data){
      const s = load(); const uid = me(s);
      if (s.offline) throw err('unavailable');
      s.users[uid] = Object.assign(s.users[uid] || {}, { data: JSON.stringify(data) });
      log(s, 'saveData'); save(s);
    },
    async setupProfile(name){
      const s = load(); const uid = me(s);
      const v = s.users[uid] = s.users[uid] || {};
      v.name = v.name || name;
      if (!v.code){ v.code = 'C' + uid.replace(/[^A-Z0-9]/gi, '').toUpperCase().slice(0, 5).padEnd(5, 'X'); s.codes[v.code] = uid; }
      save(s);
      return { name: v.name, code: v.code };
    },
    async rename(name){ const s = load(); const uid = me(s); s.users[uid].name = name; save(s); },
    async addFriend(code){
      const s = load(); const uid = me(s);
      const fid = s.codes[String(code).toUpperCase()];
      if (!fid) return { status: 'unknown' };
      if (fid === uid) return { status: 'self' };
      const mine = s.friends[uid] = s.friends[uid] || [];
      if (mine.includes(fid)) return { status: 'already', name: nameOf(s, fid) };
      mine.push(fid);
      (s.friends[fid] = s.friends[fid] || []).push(uid);
      save(s);
      return { status: 'added', name: nameOf(s, fid) };
    },
    async friendName(fid){ return nameOf(load(), fid); },
    async removeFriend(fid){
      const s = load(); const uid = me(s);
      s.friends[uid] = (s.friends[uid] || []).filter(x => x !== fid);
      s.friends[fid] = (s.friends[fid] || []).filter(x => x !== uid);
      save(s);
    },
    async saveScores(name, days){ const s = load(); const uid = me(s); s.scores[uid] = { name, days }; save(s); },
    async leaderboard(date){
      const s = load(); const uid = me(s);
      return [uid, ...(s.friends[uid] || [])].map(id => ({
        uid: id, me: id === uid, name: (s.scores[id] && s.scores[id].name) || nameOf(s, id),
        scores: (s.scores[id] && s.scores[id].days && s.scores[id].days[date]) || {}
      }));
    },
    async deleteAccount(){
      const s = load(); const uid = me(s);
      (s.friends[uid] || []).forEach(f => { s.friends[f] = (s.friends[f] || []).filter(x => x !== uid); });
      delete s.friends[uid]; delete s.scores[uid];
      if (s.users[uid] && s.users[uid].code) delete s.codes[s.users[uid].code];
      delete s.users[uid];
      for (const [k, a] of Object.entries(s.accounts)) if (a.uid === uid) delete s.accounts[k];
      s.current = null; save(s); emit();
    }
  };
}
