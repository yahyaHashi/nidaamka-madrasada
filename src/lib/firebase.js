import { getApp, getApps, initializeApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  getFirestore,
  initializeFirestore,
  limit,
  onSnapshot,
  persistentLocalCache,
  persistentMultipleTabManager,
  query,
  setDoc,
  where,
} from 'firebase/firestore';

const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
  appId: import.meta.env.VITE_FIREBASE_APP_ID,
};

const hasFirebaseConfig = Object.values(firebaseConfig).every(
  (value) => typeof value === 'string' && value.trim().length > 0
);

const schoolId = import.meta.env.VITE_FIREBASE_SCHOOL_ID || 'default_school';

let clientPromise = null;

export const getFirebaseClient = async () => {
  if (!hasFirebaseConfig) return null;

  if (clientPromise) {
    return clientPromise;
  }

  clientPromise = (async () => {
    const app = getApps().length ? getApp() : initializeApp(firebaseConfig);

    let db;
    if (
      typeof window !== 'undefined' &&
      typeof initializeFirestore === 'function' &&
      typeof persistentLocalCache === 'function'
    ) {
      try {
        db = initializeFirestore(app, {
          localCache: persistentLocalCache({
            tabManager:
              typeof persistentMultipleTabManager === 'function'
                ? persistentMultipleTabManager()
                : undefined,
          }),
        });
      } catch {
        db = getFirestore(app);
      }
    } else {
      db = getFirestore(app);
    }

    const auth = getAuth(app);

    return {
      app,
      auth,
      db,
      authModule: {
        GoogleAuthProvider,
        onAuthStateChanged,
        signInWithEmailAndPassword,
        signInWithPopup,
        signOut,
      },
      firestoreModule: {
        collection,
        deleteDoc,
        doc,
        getDoc,
        getDocs,
        limit,
        onSnapshot,
        query,
        setDoc,
        where,
      },
    };
  })();

  const client = await clientPromise;

  if (!client) {
    clientPromise = null;
  }

  return client;
};

export { hasFirebaseConfig, schoolId };
