import { initializeApp, getApps, getApp } from 'firebase/app';
import { 
  getAuth, 
  GoogleAuthProvider, 
  signInWithPopup, 
  signInWithRedirect,
  signOut as firebaseSignOut, 
  onAuthStateChanged,
  User 
} from 'firebase/auth';
import { initializeFirestore, persistentLocalCache, persistentMultipleTabManager } from 'firebase/firestore';
import firebaseConfigJson from '../../firebase-applet-config.json';
import { companyOwnerUid } from '../config/companyLogin';

const firebaseConfig = {
  apiKey: firebaseConfigJson.apiKey,
  authDomain: firebaseConfigJson.authDomain,
  projectId: firebaseConfigJson.projectId,
  storageBucket: firebaseConfigJson.storageBucket,
  messagingSenderId: firebaseConfigJson.messagingSenderId,
  appId: firebaseConfigJson.appId,
};

const app = companyOwnerUid
  ? getApps().find(app => app.name === 'liare-company') ?? initializeApp(firebaseConfig, 'liare-company')
  : getApps().some(app => app.name === '[DEFAULT]') ? getApp() : initializeApp(firebaseConfig);

export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({
  prompt: 'select_account',
});

// Configure Firestore with auto-detect long polling for resilient connection in iframe and sandboxed environments
export const db = initializeFirestore(
  app,
  {
    experimentalAutoDetectLongPolling: true,
    // Keep immutable records between visits, including when several tabs are open.
    // The record adapter still reads mutable manifests directly from the server.
    ...(typeof indexedDB !== 'undefined' ? {
      localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }),
    } : {}),
  },
  firebaseConfigJson.firestoreDatabaseId && firebaseConfigJson.firestoreDatabaseId !== '(default)'
    ? firebaseConfigJson.firestoreDatabaseId
    : undefined
);


export { 
  signInWithPopup, 
  signInWithRedirect,
  firebaseSignOut, 
  onAuthStateChanged,
  type User 
};
