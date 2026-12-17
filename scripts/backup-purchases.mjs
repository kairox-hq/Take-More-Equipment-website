/**
 * Encrypted, incremental backup of the private purchase register.
 * Run with a dedicated Purchases archive identity. This script does not need a service key.
 */
import { createCipheriv, createDecipheriv, createHash, randomBytes, randomUUID } from "node:crypto";
import { mkdir, mkdtemp, readFile, readdir, rename, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { isAbsolute, join, resolve, sep } from "node:path";

process.umask(0o077);

const magic = Buffer.from("TMP1");
const maximumFile = 25 * 1024 * 1024;
const idPattern = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const digest = value => createHash("sha256").update(value).digest("hex");

function encrypt(input, key, context) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv, { authTagLength: 16 });
  cipher.setAAD(Buffer.from(context));
  return Buffer.concat([magic, iv, cipher.update(input), cipher.final(), cipher.getAuthTag()]);
}

function decrypt(input, key, context) {
  if (input.length < 32 || !input.subarray(0, 4).equals(magic)) throw new Error("Invalid archive header.");
  const cipher = createDecipheriv("aes-256-gcm", key, input.subarray(4, 16), { authTagLength: 16 });
  cipher.setAAD(Buffer.from(context));
  cipher.setAuthTag(input.subarray(-16));
  return Buffer.concat([cipher.update(input.subarray(16, -16)), cipher.final()]);
}

async function writeAtomic(path, bytes) {
  const temporary = `${path}.${randomUUID()}.pending`;
  try {
    await writeFile(temporary, bytes, { flag: "wx", mode: 0o600 });
    await rename(temporary, path);
  } finally {
    await rm(temporary, { force: true });
  }
}

function documentKey(document) {
  if (!idPattern.test(document.id) || !idPattern.test(document.purchase_id) ||
    document.object_key !== `${document.purchase_id}/${document.id}` ||
    !Number.isSafeInteger(document.size_bytes) || document.size_bytes < 1 || document.size_bytes > maximumFile) {
    throw new Error("Unexpected attachment metadata.");
  }
  return document.object_key;
}

function locations(root) {
  return { objects: join(root, "objects"), snapshots: join(root, "snapshots") };
}

async function prepare(root) {
  const paths = locations(root);
  await mkdir(root, { recursive: true, mode: 0o700 });
  for (const directory of [root, paths.objects, paths.snapshots]) {
    await mkdir(directory, { recursive: true, mode: 0o700 });
    const permissions = await stat(directory);
    if (permissions.mode & 0o077) throw new Error("Set the archive directories to private permissions.");
  }
  return paths;
}

async function mostRecent(paths, key) {
  const name = (await readdir(paths.snapshots))
    .filter(file => /^snapshot-[0-9T.Z-]+\.enc$/.test(file)).sort().at(-1);
  if (!name) return null;
  return JSON.parse(decrypt(await readFile(join(paths.snapshots, name)), key, name).toString("utf8"));
}

async function connect() {
  const url = new URL(process.env.TAKEMORE_PURCHASES_BACKUP_URL ?? "");
  if (url.protocol !== "https:" || url.username || url.password || url.pathname !== "/") {
    throw new Error("Invalid purchase archive service URL.");
  }
  const { TAKEMORE_PURCHASES_BACKUP_KEY: apikey, TAKEMORE_PURCHASES_BACKUP_EMAIL: email,
    TAKEMORE_PURCHASES_BACKUP_PASSWORD: password } = process.env;
  if (!apikey || !email || !password) throw new Error("The read-only archive account is not configured.");
  const login = await fetch(new URL("/auth/v1/token?grant_type=password", url), {
    method: "POST", headers: { apikey, "Content-Type": "application/json" },
    body: JSON.stringify({ email, password }), signal: AbortSignal.timeout(30000),
  });
  if (!login.ok) throw new Error(`Archive sign-in failed (HTTP ${login.status}).`);
  const { access_token } = await login.json();
  if (!access_token) throw new Error("Archive sign-in returned no session.");
  const headers = { apikey, Authorization: `Bearer ${access_token}` };
  return (path, options = {}) => fetch(new URL(path, url), {
    ...options, headers: { ...headers, ...options.headers }, signal: AbortSignal.timeout(120000),
  });
}

async function downloadDocument(request, document) {
  const path = documentKey(document).split("/").map(encodeURIComponent).join("/");
  const response = await request(`/storage/v1/object/authenticated/purchase-evidence-backups/${path}`);
  if (!response.ok) throw new Error(`Attachment backup unavailable (HTTP ${response.status}).`);
  const contents = Buffer.from(await response.arrayBuffer());
  if (contents.length !== document.size_bytes) throw new Error("Attachment backup size does not match the register.");
  return contents;
}

async function saveSnapshot(paths, key, records, request) {
  if (records.version !== 1 || !Array.isArray(records.documents) || !Array.isArray(records.purchases)) {
    throw new Error("Unsupported archive format.");
  }
  const previous = await mostRecent(paths, key);
  const fingerprints = {};
  for (const document of records.documents.filter(value => value.ready_at)) {
    const objectKey = documentKey(document);
    const localName = join(paths.objects, `${document.id}.enc`);
    const current = await stat(localName).catch(error => {
      if (error.code !== "ENOENT") throw error;
      return null;
    });
    const known = previous?.fingerprints[document.id];
    const archived = current?.size === document.size_bytes + 32
      ? await readFile(localName).then(envelope => decrypt(envelope, key, objectKey)).catch(() => null)
      : null;
    if (archived && (!known || known === digest(archived))) {
      fingerprints[document.id] = known ?? digest(archived);
    } else {
      const bytes = await downloadDocument(request, document);
      fingerprints[document.id] = digest(bytes);
      await writeAtomic(localName, encrypt(bytes, key, objectKey));
      const recovered = decrypt(await readFile(localName), key, objectKey);
      if (digest(recovered) !== fingerprints[document.id]) throw new Error("Attachment backup verification failed.");
    }
  }
  const snapshot = { records, fingerprints };
  const contents = Buffer.from(JSON.stringify(snapshot));
  if (previous && digest(JSON.stringify(previous)) === digest(contents)) {
    return { purchases: records.purchases.length, attachments: Object.keys(fingerprints).length, changed: false };
  }
  const name = `snapshot-${new Date().toISOString().replaceAll(":", "-")}.enc`;
  await writeAtomic(join(paths.snapshots, name), encrypt(contents, key, name));
  return { purchases: records.purchases.length, attachments: Object.keys(fingerprints).length, changed: true };
}

async function verify(paths, key, target) {
  const snapshot = await mostRecent(paths, key);
  if (!snapshot) throw new Error("There is no completed snapshot.");
  const documents = snapshot.records.documents.filter(value => value.ready_at);
  if (target) {
    await mkdir(target, { mode: 0o700 });
    await mkdir(join(target, "objects"), { mode: 0o700 });
  }
  for (const document of documents) {
    const objectKey = documentKey(document);
    const data = decrypt(await readFile(join(paths.objects, `${document.id}.enc`)), key, objectKey);
    if (data.length !== document.size_bytes || snapshot.fingerprints[document.id] !== digest(data)) {
      throw new Error("An attachment did not pass archive verification.");
    }
    if (target) await writeFile(join(target, "objects", document.id), data, { mode: 0o600, flag: "wx" });
  }
  if (target) {
    await writeFile(join(target, "register.json"), JSON.stringify(snapshot.records, null, 2), { mode: 0o600, flag: "wx" });
  }
  return { purchases: snapshot.records.purchases.length, attachments: documents.length };
}

async function selfTest() {
  const scratch = await mkdtemp(join(tmpdir(), "take-more-purchase-backup-"));
  try {
    const paths = await prepare(join(scratch, "archive"));
    const key = randomBytes(32);
    const purchase = randomUUID();
    const document = randomUUID();
    const original = Buffer.from("%PDF-1.7\nSynthetic backup fixture.\n%%EOF");
    const records = { version: 1, purchases: [{ id: purchase }], documents: [{
      id: document, purchase_id: purchase, object_key: `${purchase}/${document}`,
      size_bytes: original.length, ready_at: "2026-01-01T10:00:00Z",
    }] };
    const request = async () => new Response(original);
    const initial = await saveSnapshot(paths, key, records, request);
    const repeated = await saveSnapshot(paths, key, records, () => { throw new Error("Unexpected second download."); });
    const restored = join(scratch, "restored");
    await verify(paths, key, restored);
    if (!initial.changed || repeated.changed || !(await readFile(join(restored, "objects", document))).equals(original)) {
      throw new Error("Archive round-trip failed.");
    }
    const objectPath = join(paths.objects, `${document}.enc`);
    const bytes = await readFile(objectPath);
    bytes[20] ^= 1;
    await writeFile(objectPath, bytes);
    const rejected = await verify(paths, key).then(() => false, () => true);
    if (!rejected) throw new Error("A modified ciphertext passed verification.");
    console.log("Verified encrypted snapshot, incremental retry, exact attachment restore and tamper rejection.");
  } finally {
    await rm(scratch, { recursive: true, force: true });
  }
}

async function main() {
  const [command = "pull", destination] = process.argv.slice(2);
  if (command === "self-test") return selfTest();
  const root = process.env.TAKEMORE_PURCHASES_BACKUP_DIRECTORY ?? "";
  const keyFile = process.env.TAKEMORE_PURCHASES_BACKUP_KEY_FILE ?? "";
  if (!isAbsolute(root) || !isAbsolute(keyFile) || resolve(keyFile).startsWith(resolve(root) + sep)) {
    throw new Error("Use a private archive directory and a separate private key file.");
  }
  if ((await stat(keyFile)).mode & 0o077) throw new Error("The archive key needs private file permissions.");
  const key = await readFile(keyFile);
  if (key.length !== 32) throw new Error("Expected a 32-byte archive key.");
  const paths = await prepare(root);
  if (command === "verify" || command === "restore") {
    const target = command === "restore" ? destination : undefined;
    if (command === "restore" && (!target || !isAbsolute(target) || resolve(target) === resolve(root) ||
      resolve(target).startsWith(resolve(root) + sep))) {
      throw new Error("Choose a new private directory outside the archive.");
    }
    const result = await verify(paths, key, target);
    console.log(`${target ? "Restored" : "Verified"} ${result.purchases} purchases and ${result.attachments} attachments.`);
    return;
  }
  if (command !== "pull") throw new Error("Use pull, verify or restore.");
  const request = await connect();
  const response = await request("/rest/v1/rpc/purchase_archive_manifest", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: "{}",
  });
  if (!response.ok) throw new Error(`Register backup failed (HTTP ${response.status}).`);
  const result = await saveSnapshot(paths, key, await response.json(), request);
  console.log(`${new Date().toISOString()} | ${result.changed ? "Saved" : "Current"}: ${result.purchases} purchases, ${result.attachments} attachments.`);
}

main().catch(error => {
  console.error(`Purchase archive: ${error.message}`);
  process.exitCode = 1;
});
