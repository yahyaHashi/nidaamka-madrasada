#!/usr/bin/env node
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import process from 'node:process';

const DEFAULT_PLAN_PATH = './scripts/passphrase-plan.json';

const printHelp = () => {
  console.log(`
Usage:
  node scripts/migrate-auth-passphrases.mjs [options]

Options:
  --plan <path>                 JSON file with accounts to migrate (default: scripts/passphrase-plan.json)
  --apply                       Apply writes (default is dry-run)
  --school-id <id>              Firestore school id (default: FIREBASE_SCHOOL_ID, VITE_FIREBASE_SCHOOL_ID, or "default_school")
  --project-id <id>             Firebase project id (optional with ADC)
  --service-account <path>      Path to service account JSON file
  --remove-legacy-admin-alias   Delete old public_usernames/admin doc after migrating to maamulaha
  --help                        Show this help

The plan file is never committed. Copy scripts/passphrase-plan.example.json
to scripts/passphrase-plan.json and fill in the accounts you want to migrate.

Plan item shape:
  { "username": "teacher1", "role": "teacher", "passphrase": "change-me" }
  { "username": "maamulaha", "role": "admin", "passphrase": "change-me", "aliases": ["admin"] }

Examples:
  npm run migrate:passphrases -- --school-id default_school
  npm run migrate:passphrases -- --school-id default_school --apply
  npm run migrate:passphrases -- --plan ./scripts/passphrase-plan.json --service-account ./service-account.json --apply
`);
};

const getArgValue = (flag) => {
  const exactIndex = process.argv.indexOf(flag);
  if (exactIndex >= 0 && process.argv[exactIndex + 1]) {
    return String(process.argv[exactIndex + 1]);
  }
  const prefixed = process.argv.find((arg) => arg.startsWith(`${flag}=`));
  if (!prefixed) return '';
  return String(prefixed.slice(flag.length + 1));
};

const hasArg = (flag) =>
  process.argv.includes(flag) || process.argv.includes(`${flag}=true`);

const normalizeRole = (value) =>
  String(value || '')
    .trim()
    .toLowerCase() === 'admin'
    ? 'admin'
    : 'teacher';

const loadFirebaseAdmin = async () => {
  try {
    const [appMod, authMod, firestoreMod] = await Promise.all([
      import('firebase-admin/app'),
      import('firebase-admin/auth'),
      import('firebase-admin/firestore'),
    ]);

    return {
      applicationDefault: appMod.applicationDefault,
      cert: appMod.cert,
      getApps: appMod.getApps,
      initializeApp: appMod.initializeApp,
      getAuth: authMod.getAuth,
      getFirestore: firestoreMod.getFirestore,
    };
  } catch {
    throw new Error(
      'Missing dependency "firebase-admin". Run: npm i -D firebase-admin'
    );
  }
};

const initFirebaseAdmin = async ({ serviceAccountPath, projectId, admin }) => {
  const { applicationDefault, cert, getApps, initializeApp } = admin;

  const existing = getApps();
  if (existing.length > 0) {
    return existing[0];
  }

  if (serviceAccountPath) {
    if (!existsSync(serviceAccountPath)) {
      throw new Error(`Service account file not found: ${serviceAccountPath}`);
    }
    const raw = await readFile(serviceAccountPath, 'utf8');
    const json = JSON.parse(raw);
    return initializeApp({
      credential: cert(json),
      projectId: projectId || json.project_id,
    });
  }

  return initializeApp({
    credential: applicationDefault(),
    ...(projectId ? { projectId } : {}),
  });
};

const loadPassphrasePlan = async (planPath) => {
  if (!planPath || !existsSync(planPath)) {
    throw new Error(
      `Passphrase plan not found: ${planPath || DEFAULT_PLAN_PATH}. Copy scripts/passphrase-plan.example.json to scripts/passphrase-plan.json and fill in your accounts.`
    );
  }

  const raw = await readFile(planPath, 'utf8');
  const parsed = JSON.parse(raw);
  if (!Array.isArray(parsed) || parsed.length === 0) {
    throw new Error('Passphrase plan must be a non-empty JSON array.');
  }

  return parsed.map((item, index) => {
    const username = String(item?.username || '').trim();
    const passphrase = String(item?.passphrase || '');
    if (!username || !passphrase) {
      throw new Error(`Plan item ${index + 1} must include "username" and "passphrase".`);
    }
    return { ...item, username, passphrase };
  });
};

const main = async () => {
  if (hasArg('--help')) {
    printHelp();
    return;
  }

  const planPath = getArgValue('--plan') || process.env.PASSPHRASE_PLAN || DEFAULT_PLAN_PATH;
  const plan = await loadPassphrasePlan(planPath);

  const admin = await loadFirebaseAdmin();
  const shouldApply = hasArg('--apply');
  const removeLegacyAdminAlias = hasArg('--remove-legacy-admin-alias');
  const schoolId =
    getArgValue('--school-id') ||
    process.env.FIREBASE_SCHOOL_ID ||
    process.env.VITE_FIREBASE_SCHOOL_ID ||
    'default_school';
  const projectId =
    getArgValue('--project-id') ||
    process.env.FIREBASE_PROJECT_ID ||
    process.env.VITE_FIREBASE_PROJECT_ID ||
    '';
  const serviceAccountPath = getArgValue('--service-account');

  const app = await initFirebaseAdmin({ serviceAccountPath, projectId, admin });
  const auth = admin.getAuth(app);
  const db = admin.getFirestore(app);
  const timestamp = new Date().toISOString();

  console.log(
    `[migrate:passphrases] mode=${shouldApply ? 'APPLY' : 'DRY_RUN'} schoolId=${schoolId} projectId=${
      app.options.projectId || projectId || 'n/a'
    }`
  );

  const results = [];
  const errors = [];

  for (const item of plan) {
    const usernameLower = String(item.username || '').trim().toLowerCase();
    const aliases = Array.isArray(item.aliases)
      ? item.aliases.map((value) => String(value || '').trim().toLowerCase()).filter(Boolean)
      : [];
    const lookupCandidates = Array.from(new Set([usernameLower, ...aliases]));

    let publicDoc = null;
    let publicDocId = '';

    for (const candidate of lookupCandidates) {
      const snap = await db
        .doc(`schools/${schoolId}/public_usernames/${candidate}`)
        .get();
      if (snap.exists) {
        publicDoc = snap;
        publicDocId = candidate;
        break;
      }
    }

    if (!publicDoc) {
      errors.push(`public_usernames doc missing for ${item.username} (${lookupCandidates.join(', ')})`);
      results.push({
        username: item.username,
        role: item.role,
        status: 'MISSING_PUBLIC_USERNAME',
        uid: '',
        email: '',
        lookup: lookupCandidates.join('|'),
      });
      continue;
    }

    const publicData = publicDoc.data() || {};
    const uid = String(publicData.uid || '').trim();
    const publicEmail = String(publicData.email || '').trim().toLowerCase();

    if (!uid) {
      errors.push(`public_usernames/${publicDocId} missing uid`);
      results.push({
        username: item.username,
        role: item.role,
        status: 'MISSING_UID',
        uid: '',
        email: publicEmail,
        lookup: publicDocId,
      });
      continue;
    }

    let authUser;
    try {
      authUser = await auth.getUser(uid);
    } catch (error) {
      errors.push(`Auth user lookup failed for ${item.username} uid=${uid}: ${error?.message || error}`);
      results.push({
        username: item.username,
        role: item.role,
        status: 'MISSING_AUTH_USER',
        uid,
        email: publicEmail,
        lookup: publicDocId,
      });
      continue;
    }

    const resolvedEmail = String(authUser.email || publicEmail || '').trim().toLowerCase();
    const role = normalizeRole(item.role);

    if (shouldApply) {
      await auth.updateUser(uid, { password: item.passphrase });

      const userRef = db.doc(`schools/${schoolId}/users/${uid}`);
      const userSnap = await userRef.get();
      const currentProfile = userSnap.exists ? userSnap.data() || {} : {};

      const nextProfile = {
        ...currentProfile,
        username: item.username,
        usernameLower,
        role,
        updatedAt: timestamp,
      };

      if (resolvedEmail) {
        nextProfile.email = resolvedEmail;
      }
      if (role === 'admin') {
        nextProfile.magaca = 'Maamulaha';
      }

      await userRef.set(nextProfile, { merge: true });

      const canonicalPublicRef = db.doc(`schools/${schoolId}/public_usernames/${usernameLower}`);
      await canonicalPublicRef.set(
        {
          email: resolvedEmail,
          uid,
          updatedAt: timestamp,
        },
        { merge: true }
      );

      if (
        removeLegacyAdminAlias &&
        role === 'admin' &&
        publicDocId === 'admin' &&
        usernameLower !== 'admin'
      ) {
        await db.doc(`schools/${schoolId}/public_usernames/admin`).delete();
      }
    }

    results.push({
      username: item.username,
      role,
      status: shouldApply ? 'UPDATED' : 'READY',
      uid,
      email: resolvedEmail,
      lookup: publicDocId,
    });
  }

  console.table(results);

  if (errors.length > 0) {
    console.error('\nIssues:');
    errors.forEach((line) => console.error(`- ${line}`));
    process.exitCode = 1;
    return;
  }

  console.log(
    `\nDone. ${shouldApply ? 'Applied passphrase + profile updates.' : 'Dry-run complete (no writes).'}`
  );
};

main().catch((error) => {
  console.error('[migrate:passphrases] failed:', error);
  process.exitCode = 1;
});
