// Il progetto Firebase per l'accesso, la sincronizzazione e la classifica con gli amici.
// Con null l'app funziona solo da ospite, come sempre: niente accesso, niente rete in più.
// Per attivarlo si incolla qui la configurazione web del progetto (vedi «Accesso e amici»
// nel README). Questi valori non sono segreti: identificano il progetto, e a proteggere i
// dati sono le regole in firestore.rules.
window.CRONOTECA_FIREBASE = {
  apiKey: 'AIzaSyA8WZ_Zh0L_XmYo4wELw_NzL3T9cr4yw1c',
  authDomain: 'cronoteca-app.firebaseapp.com',
  projectId: 'cronoteca-app',
  storageBucket: 'cronoteca-app.firebasestorage.app',
  messagingSenderId: '392420170279',
  appId: '1:392420170279:web:95c44900c8711bc9f70c02'
};
// L'accesso con Google: va prima attivato nella console di Firebase (chiede un'email di
// assistenza, vedi README). Finché è false si entra solo con email e password.
window.CRONOTECA_GOOGLE = false;
