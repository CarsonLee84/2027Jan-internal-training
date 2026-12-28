// Shared data in the jan-internal-training Firestore. These config values are public by design;
// firestore.rules decides who can do what (items, meta: open to everyone; rsvp: send only, host reads).
const TR_CONFIG = {
  apiKey: "AIzaSyCkfdE0_d5gsR_iZKG__eJ0DZXoidbUFsg",
  authDomain: "jan-internal-training.firebaseapp.com",
  projectId: "jan-internal-training",
  storageBucket: "jan-internal-training.firebasestorage.app",
  messagingSenderId: "709729286106",
  appId: "1:709729286106:web:21079a9a73fbcf9f8a32e3"
};
const TR_BASE = "https://www.gstatic.com/firebasejs/10.12.2/";
window.openFirebase = async () => {
  const [app, fs] = await Promise.all([import(TR_BASE + "firebase-app.js"), import(TR_BASE + "firebase-firestore.js")]);
  const a = app.initializeApp(TR_CONFIG);
  return { app: a, fs, db: fs.getFirestore(a), auth: () => import(TR_BASE + "firebase-auth.js") };
};
window.openStore = async () => {
  const { fs, db } = await window.openFirebase();
  const col = p => fs.collection(db, p);
  const wrap = r => ({
    id: r.id,
    set: d => fs.setDoc(r, d),
    update: d => fs.updateDoc(r, d),
    delete: () => fs.deleteDoc(r),
    onSnapshot: (next, err) => fs.onSnapshot(r, s => next({ exists: s.exists(), data: () => s.data() }), err)
  });
  return {
    collection: p => ({
      doc: id => wrap(id ? fs.doc(col(p), id) : fs.doc(col(p))),
      onSnapshot: (next, err) => fs.onSnapshot(col(p), { includeMetadataChanges: true }, next, err)
    }),
    doc: path => { const [p, id] = path.split("/"); return wrap(fs.doc(col(p), id)); }
  };
};
