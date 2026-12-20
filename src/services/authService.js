import { users as fallbackUsers } from '../data/users';
import { getFirebaseClient, hasFirebaseConfig, schoolId } from '../lib/firebase';

const defaultLoginDomain = String(import.meta.env.VITE_DEFAULT_LOGIN_DOMAIN || 'school.local')
  .trim()
  .toLowerCase();
const isBrowser = typeof window !== 'undefined';
const AUTH_CACHE_KEYS = {
  emailLookup: 'auth_email_lookup_db',
  profileByUid: 'auth_profile_by_uid_db',
};

const readCache = (key, fallback) => {
  if (!isBrowser) return fallback;
  try {
    const parsed = JSON.parse(window.localStorage.getItem(key) || 'null');
    if (parsed === null) return fallback;
    return parsed;
  } catch {
    return fallback;
  }
};

const writeCache = (key, value) => {
  if (!isBrowser) return;
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore local cache write failures.
  }
};

const readEmailLookupCache = (identifierLower) => {
  const all = readCache(AUTH_CACHE_KEYS.emailLookup, {});
  return String(all?.[identifierLower] || '').trim().toLowerCase() || null;
};

const writeEmailLookupCache = (identifierLower, email) => {
  const all = readCache(AUTH_CACHE_KEYS.emailLookup, {});
  writeCache(AUTH_CACHE_KEYS.emailLookup, {
    ...(all && typeof all === 'object' ? all : {}),
    [identifierLower]: String(email || '').trim().toLowerCase(),
  });
};

const readProfileCache = (uid) => {
  const all = readCache(AUTH_CACHE_KEYS.profileByUid, {});
  const entry = all?.[uid];
  return entry && typeof entry === 'object' ? entry : null;
};

const writeProfileCache = (uid, profile) => {
  if (!uid || !profile || typeof profile !== 'object') return;
  const all = readCache(AUTH_CACHE_KEYS.profileByUid, {});
  writeCache(AUTH_CACHE_KEYS.profileByUid, {
    ...(all && typeof all === 'object' ? all : {}),
    [uid]: profile,
  });
};

const normalizeRole = (value) => {
  const normalized = String(value || 'teacher').trim().toLowerCase();
  return normalized === 'admin' ? 'admin' : 'teacher';
};

const normalizeClassIds = (profile = {}) => {
  const arrayClassIds = Array.isArray(profile.classIds) ? profile.classIds : [];
  const stringClassIds =
    typeof profile.classIds === 'string' ? profile.classIds.split(',') : [];
  const singularClassIds = [profile.fasalkaId, profile.classId];

  return Array.from(
    new Set(
      [...arrayClassIds, ...stringClassIds, ...singularClassIds]
        .map((value) => String(value || '').trim())
        .filter(Boolean)
    )
  );
};

const toAppUser = ({ uid, profile = {}, email = '' }) => {
  const classIds = normalizeClassIds(profile);
  const primaryClassId = classIds[0] || '';

  return {
    id: uid,
    username: profile.username || (String(email || '').split('@')[0] || email || ''),
    magaca: profile.magaca || profile.displayName || email || 'User',
    role: normalizeRole(profile.role),
    galin: profile.galin || profile.shift || '',
    fasalkaId: profile.fasalkaId || profile.classId || primaryClassId,
    classId: profile.classId || profile.fasalkaId || primaryClassId,
    classIds,
    email,
  };
};

const buildBootstrapProfileFromFallback = ({ identifier = '', email = '' } = {}) => {
  const normalizedIdentifier = String(identifier || '').trim().toLowerCase();
  const normalizedEmail = String(email || '').trim().toLowerCase();
  const emailLocalPart = normalizedEmail.includes('@')
    ? normalizedEmail.split('@')[0]
    : normalizedEmail;
  const lookup = normalizedIdentifier || emailLocalPart;
  if (!lookup) return null;

  const matched = fallbackUsers.find((user) => {
    const username = String(user.username || '').trim().toLowerCase();
    return username === lookup;
  });

  if (!matched) return null;

  const classIds = Array.from(
    new Set(
      [
        ...(Array.isArray(matched.classIds) ? matched.classIds : []),
        matched.fasalkaId,
        matched.classId,
      ]
        .map((value) => String(value || '').trim())
        .filter(Boolean)
    )
  );
  const primaryClassId = classIds[0] || '';

  return {
    username: matched.username || lookup,
    usernameLower: String(matched.username || lookup).trim().toLowerCase(),
    magaca: matched.magaca || matched.username || lookup,
    role: normalizeRole(matched.role),
    galin: matched.galin || '',
    fasalkaId: matched.fasalkaId || matched.classId || primaryClassId,
    classId: matched.classId || matched.fasalkaId || primaryClassId,
    classIds,
    email: normalizedEmail || `${lookup}@${defaultLoginDomain}`,
  };
};

const loginWithFallbackUsers = (identifier, password) => {
  const normalizedIdentifier = String(identifier || '').trim().toLowerCase();
  const localPart = normalizedIdentifier.includes('@')
    ? normalizedIdentifier.split('@')[0]
    : normalizedIdentifier;

  const matched = fallbackUsers.find((user) => {
    const username = String(user.username || '').trim().toLowerCase();
    const expectedPassphrase = String(user.passphrase || user.password || '');
    return (
      (username === normalizedIdentifier || username === localPart) &&
      expectedPassphrase === String(password || '')
    );
  });

  if (!matched) {
    throw new Error('Username-ka ama Passphrase-ka aad gelisay waa khalad!');
  }

  return {
    ...matched,
    role: matched.role || 'teacher',
  };
};

const resolveEmailByIdentifier = async (
  client,
  identifier,
  { includeLookup = true, ignoreCache = false } = {}
) => {
  const trimmed = String(identifier || '').trim();
  if (trimmed.includes('@')) return trimmed;

  const normalized = trimmed.toLowerCase();
  if (!ignoreCache) {
    const cachedEmail = readEmailLookupCache(normalized);
    if (cachedEmail) {
      return cachedEmail;
    }
  }

  if (includeLookup) {
    const usernameRef = client.firestoreModule.doc(
      client.db,
      'schools',
      schoolId,
      'public_usernames',
      normalized
    );
    const usernameResult = await client.firestoreModule.getDoc(usernameRef);

    if (usernameResult.exists()) {
      const profile = usernameResult.data();
      if (profile?.email) {
        writeEmailLookupCache(normalized, profile.email);
        return profile.email;
      }
    }
  }

  // Safe fallback for initial bootstrapping when public_usernames is not yet populated.
  const fallbackLocalPart = normalized.replace(/[^a-z0-9._%+-]/g, '');
  if (fallbackLocalPart && defaultLoginDomain) {
    const fallbackEmail = `${fallbackLocalPart}@${defaultLoginDomain}`;
    writeEmailLookupCache(normalized, fallbackEmail);
    return fallbackEmail;
  }

  throw new Error('User-kan lama helin. Fadlan la xiriir maamulka.');
};

const mapFirebaseError = (error) => {
  const code = error?.code || '';
  const message = String(error?.message || '').toLowerCase();

  if (code.includes('auth/invalid-credential')) {
    return 'Username-ka ama Passphrase-ka aad gelisay waa khalad!';
  }

  if (code.includes('auth/wrong-password')) {
    return 'Passphrase-ka aad gelisay waa khalad!';
  }

  if (code.includes('auth/user-not-found')) {
    return 'User-kan lama helin. Hubi email-ka aad gelisay.';
  }

  if (code.includes('auth/too-many-requests')) {
    return 'Isku dayo badan ayaa dhacay. Sug daqiiqado yar kadibna mar kale isku day.';
  }

  if (code.includes('auth/popup-closed-by-user') || code.includes('auth/cancelled-popup-request')) {
    return 'Google login waa la joojiyay.';
  }

  if (code.includes('auth/account-exists-with-different-credential')) {
    return 'Email-kan wuxuu hore ugu xiran yahay hab kale. Fadlan ku gal Email + Passphrase.';
  }

  if (code.includes('permission-denied') || message.includes('missing or insufficient permissions')) {
    return 'Ogolaansho kuma lihid akhrinta xogta user-ka. Hubi Firestore rules.';
  }

  return 'Login-ka wuu fashilmay. Fadlan mar kale isku day.';
};

const resolveUserProfileAfterAuth = async ({ client, uid, email, identifier = '' }) => {
  const cachedProfile = readProfileCache(uid);
  if (cachedProfile) {
    void (async () => {
      try {
        const profileRef = client.firestoreModule.doc(client.db, 'schools', schoolId, 'users', uid);
        const profileSnap = await client.firestoreModule.getDoc(profileRef);
        if (profileSnap.exists()) {
          writeProfileCache(uid, profileSnap.data());
        }
      } catch {
        // Keep cached profile when refresh fails.
      }
    })();

    return toAppUser({
      uid,
      profile: cachedProfile,
      email,
    });
  }

  const profileRef = client.firestoreModule.doc(client.db, 'schools', schoolId, 'users', uid);
  const profileSnap = await client.firestoreModule.getDoc(profileRef);

  if (!profileSnap.exists()) {
    const bootstrapProfile = buildBootstrapProfileFromFallback({ identifier, email });
    if (!bootstrapProfile) {
      throw new Error('PROFILE_MISSING');
    }

    await client.firestoreModule.setDoc(
      profileRef,
      {
        ...bootstrapProfile,
        updatedAt: new Date().toISOString(),
      },
      { merge: true }
    );

    writeProfileCache(uid, bootstrapProfile);
    return toAppUser({
      uid,
      profile: bootstrapProfile,
      email: bootstrapProfile.email || email,
    });
  }

  writeProfileCache(uid, profileSnap.data());

  return toAppUser({
    uid,
    profile: profileSnap.data(),
    email,
  });
};

export const loginUser = async ({ identifier, password }) => {
  if (!hasFirebaseConfig) {
    return loginWithFallbackUsers(identifier, password);
  }

  const client = await getFirebaseClient();

  if (!client) {
    return loginWithFallbackUsers(identifier, password);
  }

  try {
    const trimmedIdentifier = String(identifier || '').trim();
    const useDirectEmail = trimmedIdentifier.includes('@');
    let email = useDirectEmail
      ? trimmedIdentifier
      : await resolveEmailByIdentifier(client, trimmedIdentifier, { includeLookup: false });

    let credential;
    try {
      credential = await client.authModule.signInWithEmailAndPassword(client.auth, email, password);
    } catch (firstError) {
      const code = String(firstError?.code || '');
      const shouldRetryWithLookup =
        !useDirectEmail &&
        (code.includes('auth/invalid-credential') || code.includes('auth/user-not-found'));

      if (!shouldRetryWithLookup) {
        throw firstError;
      }

      // Force Firestore lookup on retry so a stale local cache can't keep login broken.
      email = await resolveEmailByIdentifier(client, trimmedIdentifier, {
        includeLookup: true,
        ignoreCache: true,
      });
      credential = await client.authModule.signInWithEmailAndPassword(client.auth, email, password);
    }

    if (!useDirectEmail) {
      writeEmailLookupCache(trimmedIdentifier.toLowerCase(), email);
    }

    return resolveUserProfileAfterAuth({
      client,
      uid: credential.user.uid,
      email: credential.user.email || email,
      identifier: trimmedIdentifier,
    });
  } catch (error) {
    const code = String(error?.code || '');
    const message = String(error?.message || '').toLowerCase();
    const isPermissionError =
      code.includes('permission-denied') || message.includes('missing or insufficient permissions');

    if (error?.message === 'PROFILE_MISSING') {
      await client.authModule.signOut(client.auth);
      throw new Error('User profile lama helin. Fadlan la xiriir maamulka.');
    }

    if (isPermissionError) {
      await client.authModule.signOut(client.auth);
    }

    throw new Error(mapFirebaseError(error));
  }
};

export const loginWithGoogle = async () => {
  if (!hasFirebaseConfig) {
    throw new Error('Google login wuxuu u baahan yahay Firebase setup.');
  }

  const client = await getFirebaseClient();

  if (!client) {
    throw new Error('Google login wuxuu u baahan yahay Firebase setup.');
  }

  try {
    const provider = new client.authModule.GoogleAuthProvider();
    provider.setCustomParameters({ prompt: 'select_account' });
    const credential = await client.authModule.signInWithPopup(client.auth, provider);

    return resolveUserProfileAfterAuth({
      client,
      uid: credential.user.uid,
      email: credential.user.email || '',
      identifier: credential.user.email || '',
    });
  } catch (error) {
    if (error?.message === 'PROFILE_MISSING') {
      await client.authModule.signOut(client.auth);
      throw new Error('Koontadan Google lama diiwaangelin. La xiriir maamulka.');
    }

    throw new Error(mapFirebaseError(error));
  }
};

export const logoutUser = async () => {
  const client = await getFirebaseClient();
  if (!client) return;

  try {
    await client.authModule.signOut(client.auth);
  } catch {
    // Ignore logout network failures and continue clearing local session.
  }
};

export const subscribeSessionUser = (onChange) => {
  if (typeof onChange !== 'function') return () => {};
  if (!hasFirebaseConfig) return () => {};

  let cancelled = false;
  let unsub = () => {};

  void (async () => {
    const client = await getFirebaseClient();
    if (!client || cancelled) {
      if (!cancelled) onChange(null);
      return;
    }

    unsub = client.authModule.onAuthStateChanged(client.auth, async (firebaseUser) => {
      if (cancelled) return;
      if (!firebaseUser) {
        onChange(null);
        return;
      }

      try {
        const user = await resolveUserProfileAfterAuth({
          client,
          uid: firebaseUser.uid,
          email: firebaseUser.email || '',
          identifier: firebaseUser.email || '',
        });
        if (!cancelled) onChange(user);
      } catch {
        if (!cancelled) onChange(null);
      }
    });
  })();

  return () => {
    cancelled = true;
    unsub();
  };
};

export const isCloudAuthEnabled = hasFirebaseConfig;
