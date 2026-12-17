/**
 * Every migration, against a real Postgres, with no credentials.
 *
 *   npm run test:schema
 *
 * ── Why this exists ───────────────────────────────────────────────────────
 *
 * Every other suite in this repo needs the production database: test:rls needs
 * real JWTs, test:parity and the loops need SUPABASE_ACCESS_TOKEN. That is the
 * right shape for testing POLICIES, which only exist in Supabase — but it left
 * a gap underneath them. A migration could be syntactically wrong, reference a
 * column that does not exist, or fail on its own constraint, and the first
 * place anyone would find out was `npm run db:apply` against the real thing.
 *
 * `supabase db reset` closes that gap and needs Docker. This closes it with a
 * WASM build of Postgres 18 from npm, which needs nothing at all — so it runs
 * on any machine and in CI on every push, next to check:launch.
 *
 * It builds the schema from zero, in order, each file in its own transaction,
 * exactly the way scripts/apply-migrations.mjs does it. Then it drives the
 * parts that are pure database — the item-code encoding, the delivery rule, the
 * renumber, the whole order loop — and checks the SQL against its TypeScript
 * twin in packages/core.
 *
 * ── What it does NOT prove ────────────────────────────────────────────────
 *
 * Nothing about RLS as a real signed-in user experiences it. This runs as the
 * owner, which bypasses row-level security; policies are proven by
 * packages/db/tests/rls.test.mjs through actual JWTs. This suite proves the
 * schema is buildable and the rules inside it are right. The two are different
 * questions and deliberately have different suites.
 *
 * The one substitution is `create extension unaccent`, which PGlite cannot do
 * and the shim provides as a function. Nothing else in any migration is changed.
 */

import { PGlite } from "@electric-sql/pglite";
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  allocateSoldTotal,
  planBalance,
  paymentAmount,
  checkInvoiceTotals,
  deliveryFeeCents,
  formatItemCode,
  hireFeeCents,
  normaliseItemCode,
  itemSegments,
  validSegments,
} from "@takemore/core";

const here = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS = join(here, "..", "supabase", "migrations");
const SHIM = join(here, "..", "supabase", "tests", "supabase-shim.sql");

let passed = 0;
const failures = [];
const ok = (n, d) => { passed++; console.log(`  \x1b[32mPASS\x1b[0m  ${n}${d ? `  (${d})` : ""}`); };
const fail = (n, d) => { failures.push(n); console.log(`  \x1b[31mFAIL\x1b[0m  ${n}\n        ${d}`); };
const check = (n, cond, d) => (cond ? ok(n, d) : fail(n, d));
const num = (v) => Number(v ?? 0);

const files = readdirSync(MIGRATIONS).filter((f) => f.endsWith(".sql")).sort();

const read = (file) =>
  readFileSync(join(MIGRATIONS, file), "utf8").replace(
    /create extension if not exists unaccent with schema extensions;/,
    "-- [test:schema] unaccent is provided by supabase/tests/supabase-shim.sql"
  );

/** Build the schema from nothing, pausing at `before` to seed. */
async function build({ before, seed } = {}) {
  const db = await PGlite.create();
  await db.exec(readFileSync(SHIM, "utf8"));
  for (const file of files) {
    if (before && file === before && seed) await seed(db);
    try {
      await db.exec(`begin;\n${read(file)}\n;commit;`);
    } catch (error) {
      await db.exec("rollback").catch(() => {});
      throw new Error(`${file}\n        ${String(error.message).split("\n")[0]}`);
    }
  }
  return db;
}

const one = async (db, sql, params) => (await db.query(sql, params)).rows[0];
const all = async (db, sql) => (await db.query(sql)).rows;
const refuses = async (db, sql) => {
  try { await db.exec(sql); return false; } catch { return true; }
};

/**
 * Become a signed-in staff member.
 *
 * app.staff_role() reads staff_profiles by auth.uid(), and the shim's auth.uid()
 * reads `request.jwt.claim.sub` — so setting that GUC is what a JWT looks like
 * from inside a policy. `approved_at` is not optional: 20260808130000 added
 * `and approved_at is not null`, so an unapproved account has no role at all
 * and every RPC built on it refuses.
 */
async function signIn(db, role = "owner") {
  const { id } = await one(db, "insert into auth.users (email) values ('harness@test') returning id");
  await db.exec(
    `insert into public.staff_profiles (user_id, full_name, role, active, approved_at)
     values ('${id}', 'Harness', '${role}', true, now())`
  );
  await db.exec(`set request.jwt.claim.sub = '${id}'`);
  return id;
}

// ---------------------------------------------------------------------------
// 1. Does the schema build at all?
// ---------------------------------------------------------------------------
console.log(`\nBUILDING THE SCHEMA FROM ZERO  (${files.length} migrations)`);
let db;
try {
  db = await build();
  ok(`all ${files.length} migrations applied, each in its own transaction`);
} catch (error) {
  fail("the schema builds from zero", error.message);
  console.log(`\n${passed} passed, ${failures.length} failed`);
  process.exit(1);
}

// ---------------------------------------------------------------------------
// 2. The rules, against their TypeScript twins
// ---------------------------------------------------------------------------
console.log("\nITEM CODES  (SQL vs packages/core)");
for (const n of [1, 22, 998, 999, 1000, 1001, 1998, 1999, 21977, 21978, 21979]) {
  const { c } = await one(db, `select app.encode_item_code(${n}) as c`);
  check(`encode(${n}) = ${c ?? "null"}`, c === formatItemCode(n), `sql=${c} ts=${formatItemCode(n)}`);
}

console.log("\nA CODE TYPED BY HAND  (SQL vs packages/core)");
for (const raw of ["A042", "a042", "a42", "A 042", " a4 2 ", "A1", "Z999",
                   "I042", "O042", "042", "A0421", "RG-4TX", "TME-2608-0417", ""]) {
  const { c } = await one(db, `select app.normalise_item_code('${raw}') as c`);
  check(`"${raw}" -> ${c ?? "not a code"}`, c === normaliseItemCode(raw), `sql=${c} ts=${normaliseItemCode(raw)}`);
}

console.log("\nDELIVERY FEE  (SQL vs packages/core)");
for (const km of [0, 5, 9.9, 10, 10.1, 11, 20.1, 23.4, 25, 99.9, 100, 250]) {
  const { f } = await one(db, `select public.delivery_fee_cents(${km}::numeric) as f`);
  check(`${km} km = R${num(f) / 100}`, num(f) === deliveryFeeCents(km), `sql=${f} ts=${deliveryFeeCents(km)}`);
}
// Asserted as itself and not only as a match: two implementations can agree and
// both be wrong. This is the number the owner specified.
check("100 km is R1 150, as specified", deliveryFeeCents(100) === 115_000);

// ---------------------------------------------------------------------------
// 3. The renumber, on a database that already had the old codes
// ---------------------------------------------------------------------------
console.log("\nRENUMBERING  (machines created under the old scheme)");
const renumbered = await build({
  before: "20260819090000_short_item_codes.sql",
  seed: async (d) => {
    const { id: cat } = await one(d, "select id from public.categories limit 1");
    for (let i = 1; i <= 5; i++) {
      await d.exec(`insert into public.items (title, category_id, condition_grade, list_price_cents, created_at)
                    values ('Legacy ${i}', '${cat}', 'B', ${i * 100000}, now() - interval '${10 - i} days')`);
    }
    // One soft-deleted. It still holds a code against the unique index, and
    // leaving it behind would fail items_sku_shape — and would free a dead
    // machine's code to be reissued to a live one.
    await d.exec("update public.items set deleted_at = now() where title = 'Legacy 3'");
    const rows = await all(d, "select sku from public.items");
    check("the fixtures got old-format codes", rows.every((r) => /^TME-\d{4}-\d{4,}$/.test(r.sku)));
  },
});

let rows = await all(renumbered, "select title, sku from public.items order by created_at, id");
check("every machine was renumbered, oldest first",
      rows.map((r) => r.sku).join(" ") === "A001 A002 A003 A004 A005",
      rows.map((r) => `${r.title}=${r.sku}`).join(" "));
check("the soft-deleted one was renumbered too", rows.find((r) => r.title === "Legacy 3")?.sku === "A003");

rows = await all(renumbered, "select old_sku, new_sku from app.sku_renumber_2026 order by new_sku");
check("the old-to-new map was kept", rows.length === 5 && /^TME-/.test(rows[0].old_sku),
      `${rows.length} rows, ${rows[0]?.old_sku} -> ${rows[0]?.new_sku}`);

const { id: cat } = await one(renumbered, "select id from public.categories limit 1");
let r = await one(renumbered, `insert into public.items (title, category_id) values ('Next', '${cat}') returning sku`);
check("the next intake continues the sequence rather than colliding", r.sku === "A006", r.sku);

await renumbered.exec("update public.items set sku = 'B123' where title = 'Next'");
r = await one(renumbered, "select sku from public.items where title = 'Next'");
check("a code cannot be edited after it is issued", r.sku === "A006", r.sku);

check("items_sku_shape refuses anything that is not a code",
      await refuses(renumbered, "insert into public.items (title, sku) values ('Bad', 'tme-1')"));
check("and refuses a letter that is not in the alphabet",
      await refuses(renumbered, "insert into public.items (title, sku) values ('Bad', 'I042')"));

// ---------------------------------------------------------------------------
// 4. The order loop
// ---------------------------------------------------------------------------
console.log("\nA SALE, END TO END");
await signIn(db, "owner");

const { id: category } = await one(db, "select id from public.categories limit 1");
const make = async (title, list, auction, workshop) => {
  const row = await one(db, `
    insert into public.items (title, category_id, condition_grade, list_price_cents,
                              retail_price_cents, description, status)
    values ('${title}', '${category}', 'B', ${list}, ${list * 2},
            'A machine that exists only for this suite, described at some length.', 'listed')
    returning id, sku`);
  await db.exec(`insert into public.item_costs (item_id, kind, amount_cents)
                 values ('${row.id}','auction',${auction}),('${row.id}','workshop',${workshop})`);
  await db.exec(`insert into public.item_media (item_id, kind, storage_path, position, is_placeholder)
                 values ('${row.id}','photo','t/${row.id}.jpg',0,false)`);
  // Published on purpose: "adding it takes it off the website" is only an
  // assertion if it was on it.
  await db.exec(`update public.items set published_at = now() where id = '${row.id}'`);
  return row;
};

const big = await make("Big", 3_000_000, 1_000_000, 200_000);
const small = await make("Small", 2_000_000, 500_000, 100_000);
const lead = await one(db, `insert into public.leads (full_name, email, source)
                            values ('Buyer', 'b@schema.test', 'walk_in') returning id, status`);
check("the buyer starts as a lead, not a customer", lead.status === "new", lead.status);

const revenueBefore = num((await one(db, `select coalesce(sum(revenue_cents),0) r from public.money_by_month
                                          where month = date_trunc('month', now())::date`)).r);

const order = await one(db, "insert into public.orders (status,sale_plan) values ('draft','immediate') returning id, code");
check("an order gets a readable number", /^ORD-\d{4}$/.test(order.code), order.code);

// Typed the way somebody at a counter types it: lower case, unpadded.
const typed = big.sku[0].toLowerCase() + Number(big.sku.slice(1));
await db.exec(`select public.add_order_line('${order.id}', '${typed}')`);
await db.exec(`select public.add_order_line('${order.id}', '${small.sku}')`);

r = await one(db, `select count(*) c, sum(list_price_cents) t from public.order_lines where order_id='${order.id}'`);
check(`both machines went on, one of them typed as "${typed}"`,
      num(r.c) === 2 && num(r.t) === 5_000_000, `${r.c} lines, R${num(r.t) / 100}`);

rows = await all(db, `select status, published_at, website_availability from public.items where id in ('${big.id}','${small.id}')`);
check("adding a published machine holds it and shows Reserved on the website",
      rows.every((x) => x.status === "reserved" && x.published_at && x.website_availability === "reserved"));

check("the same machine cannot go on twice",
      await refuses(db, `select public.add_order_line('${order.id}', '${big.sku}')`));
check("an order cannot be paid before somebody is on it",
      await refuses(db, `select public.confirm_order_paid('${order.id}', 4500000, 'card_machine', null)`));

await db.exec(`update public.orders set lead_id='${lead.id}' where id='${order.id}'`);
await db.exec(`update public.orders set delivery=true, delivery_address='1 Test Rd',
               delivery_km=100, delivery_km_source='manual' where id='${order.id}'`);
r = await one(db, `select delivery_fee_cents f from public.orders where id='${order.id}'`);
check("100 km is R1 150, computed by the trigger and not by the caller", num(r.f) === 115_000, `R${num(r.f) / 100}`);

await db.exec(`update public.orders set delivery_fee_cents = 1 where id='${order.id}'`);
r = await one(db, `select delivery_fee_cents f from public.orders where id='${order.id}'`);
check("a fee typed in by hand is overwritten by the rule", num(r.f) === 115_000, `R${num(r.f) / 100}`);
check("delivery without an address is refused",
      await refuses(db, `update public.orders set delivery_address='' where id='${order.id}'`));

// Asking R50 000, agreed R45 000.
await db.exec(`select public.confirm_order_paid('${order.id}', 4500000, 'card_machine', 'SLIP-1')`);

rows = await all(db, `select i.status, i.sale_price_cents s, i.sold_at, i.published_at, i.website_availability, l.sold_price_cents ls
                      from public.order_lines l join public.items i on i.id=l.item_id
                      where l.order_id='${order.id}' order by l.position`);
check("the discount is split pro-rata by asking price",
      num(rows[0].s) === 2_700_000 && num(rows[1].s) === 1_800_000,
      `R${num(rows[0].s) / 100} + R${num(rows[1].s) / 100}`);
check("and the parts sum to the whole, exactly", num(rows[0].s) + num(rows[1].s) === 4_500_000);
check("the line remembers the same figure the machine does", rows.every((x) => num(x.s) === num(x.ls)));
check("both machines are sold, dated, and off the website",
      rows.every((x) => x.status === "sold" && x.sold_at && x.published_at === null));

r = await one(db, `select status, charged_total_cents c from public.orders where id='${order.id}'`);
check("the customer pays the goods plus the delivery",
      r.status === "paid" && num(r.c) === 4_615_000, `R${num(r.c) / 100}`);

/**
 * The assertion this whole feature exists for.
 *
 * Nothing in the ops app ever wrote items.sale_price_cents, and every money
 * view computes revenue as coalesce(sale_price_cents, list_price_cents) — so
 * the dashboard reported ASKING prices and called them revenue. If this moves
 * by R50 000 rather than R45 000, the discount is still invisible.
 */
const revenueAfter = num((await one(db, `select coalesce(sum(revenue_cents),0) r from public.money_by_month
                                         where month = date_trunc('month', now())::date`)).r);
check("the reports moved by what was TAKEN, not by what was asked",
      revenueAfter - revenueBefore === 4_500_000,
      revenueAfter - revenueBefore === 5_000_000
        ? "moved by R50 000 — the asking price. sale_price_cents is not reaching the views."
        : `R${(revenueAfter - revenueBefore) / 100}`);

r = await one(db, `select cost_total_cents c, margin_cents m from public.order_economics where order_id='${order.id}'`);
check("the cost floor is the two ledgers, read live", num(r.c) === 1_800_000, `R${num(r.c) / 100}`);
check("margin is on the machines and excludes the delivery", num(r.m) === 2_700_000, `R${num(r.m) / 100}`);

r = await one(db, `select status from public.leads where id='${lead.id}'`);
check("the buyer became a customer", r.status === "customer", r.status);
r = await one(db, `select count(*) c from public.lead_events where lead_id='${lead.id}' and kind='purchased'`);
check("one 'purchased' entry for the order, not one per machine", num(r.c) === 1);
r = await one(db, "select summary from public.activity_log where entity='order' and action='status_changed'");
check("the activity log records the sale without a cost in it",
      /paid/.test(r.summary) && !/1800000|18 000/.test(r.summary), r.summary);

// ---------------------------------------------------------------------------
// 5. The document the customer walks out with
// ---------------------------------------------------------------------------
console.log("\nA DOCUMENT TO HAND THE CUSTOMER");

/**
 * The issuing business, as the ops app assembles it from its environment.
 *
 * Not read from a table on purpose — this repository is public and a bank
 * account number does not go in it. The registration number here is a
 * well-formed CIPC one so the shape check passes; whether it is the real one is
 * a question only the certificate can answer, which is why the ops app checks
 * the environment and this checks the schema.
 */
const issuer = (over = {}) =>
  JSON.stringify({
    legal_name: "Harness Equipment (Pty) Ltd",
    registration_number: "2026/328785/07",
    address: "1 Test Road, Cape Town",
    phone: "021 555 0134",
    email: "harness@test",
    bank: { name: "Test Bank", account_name: "Harness", type: "Current", number: "0000000000" },
    ...over,
  }).replace(/'/g, "''");

const issue = (kind, over) =>
  `select public.issue_invoice('${order.id}', '${kind}', '${issuer(over)}'::jsonb)`;

check("an invoice will not issue with the business details unconfigured",
      await refuses(db, issue("invoice", { registration_number: "" })));
/**
 * The one that would actually have shipped. apps/web/src/data/launch.ts carries
 * 0000/000000/00 as the frozen placeholder for the registration number, and an
 * invoice going out with it is a Companies Act s32 problem rather than a typo.
 */
check("nor with launch.ts's placeholder registration number",
      await refuses(db, issue("invoice", { registration_number: "0000/000000/00" })));
check("nor with a half-typed one",
      await refuses(db, issue("invoice", { registration_number: "2026/3287/07" })));
/**
 * The tripwire. Take More is not a registered VAT vendor, and heading a
 * document "tax invoice" without being one is an offence under the VAT Act
 * rather than a formatting choice. The day somebody sets a VAT number this must
 * stop them and make VAT a piece of work.
 */
check("and never with a VAT number, because this cannot issue a tax invoice",
      await refuses(db, issue("invoice", { vat_number: "4700324959" })));
check("a proforma cannot be issued for money already taken",
      await refuses(db, issue("proforma")));

r = await one(db, issue("invoice"));
let doc = r.issue_invoice;
check("the invoice run continues the spreadsheet rather than restarting it",
      doc.number === "INV-0015", doc.number);

let stored = await one(db, `select document d, total_cents t, warranty_notice from public.order_invoices
                            where number = '${doc.number}'`);
check("a newly issued invoice stores the additional warranty notice",
      stored.warranty_notice === "No additional warranty or guarantee unless agreed otherwise.");
check("the invoice asks for exactly what the order says the customer pays",
      num(stored.t) === 4_615_000 && num(stored.t) === num(
        (await one(db, `select charged_total_cents c from public.orders where id='${order.id}'`)).c
      ), `R${num(stored.t) / 100}`);

/**
 * The decision that shapes the whole document: the customer sees the ASKING
 * price of each machine and one discount line, not each machine's pro-rata
 * share of the discounted total. They negotiated "R45 000 for the pair"; they
 * never agreed to R27 000 and R18 000, and printing those makes the saving they
 * argued for vanish into two numbers they have not seen.
 */
check("each machine is billed at what it was asked for, not at its share of the discount",
      stored.d.lines.map((l) => l.total_cents).join() === "3000000,2000000",
      stored.d.lines.map((l) => l.total_cents).join());
check("and the machine's own code is on the line, so it can be identified later",
      stored.d.lines.every((l) => /^A\d{3}\.[1-9]\d*$/.test(l.code)),
      stored.d.lines.map((l) => l.code).join());
check("subtotal, discount and delivery add up to the total, to the cent",
      stored.d.subtotal_cents + stored.d.adjustment_cents + stored.d.delivery.fee_cents
        === stored.d.total_cents,
      `${stored.d.subtotal_cents} ${stored.d.adjustment_cents} ${stored.d.delivery.fee_cents}`);
check("the discount is shown as one line, and it is the one that was given",
      stored.d.adjustment_cents === -500_000, `${stored.d.adjustment_cents}`);
check("a paid invoice records how the money arrived",
      stored.d.payment?.method === "card_machine" && stored.d.payment?.reference === "SLIP-1");
check("and carries the issuing business's own registration number",
      stored.d.issuer.registration_number === "2026/328785/07");

/**
 * The renderer's own guard, run against what SQL actually produced.
 *
 * checkInvoiceTotals() is what stands between a document that does not add up
 * and a PDF — renderInvoicePdf() refuses rather than draws when it complains.
 * Pointing it at a real issued document is what pins the TypeScript guard to
 * the SQL that builds the thing it guards, in the one suite that needs no
 * credentials. Same idea as the delivery-fee and item-code twins above.
 */
check("the renderer's own arithmetic guard passes the document SQL built",
      checkInvoiceTotals(stored.d) === null, checkInvoiceTotals(stored.d) ?? "");
check("and it catches a document that does not add up",
      checkInvoiceTotals({ ...stored.d, total_cents: stored.d.total_cents + 1 }) !== null);

/**
 * Two taps on "Make the invoice" — a double-tap on a phone, a slow connection —
 * used to mint INV-0015 AND INV-0016 for the same sale, identical to the cent.
 * Nothing on the order has changed, so the second call must hand back the
 * first document and spend no number.
 */
r = await one(db, issue("invoice"));
check("issuing the same invoice again returns the document already issued, and mints no number",
      r.issue_invoice.number === doc.number && r.issue_invoice.reused === true && r.issue_invoice.supersedes === null,
      JSON.stringify(r.issue_invoice));
r = await one(db, `select count(*) c from public.order_invoices where order_id='${order.id}'`);
check("so there is still exactly one document on the record", num(r.c) === 1, `${r.c}`);
r = await one(db, "select last_value v, is_called c from app.invoice_number_seq");
check("and the invoice sequence did not move", num(r.v) === 15, `${r.v}`);

/**
 * The audit's critical one. removeLine() used to delete through RLS, match no
 * rows on a paid order, and then un-sell the machine anyway. The RPC refuses
 * in words and touches nothing.
 */
check("a machine cannot be taken off a PAID order",
      await refuses(db, `select public.remove_order_line('${order.id}', '${big.id}')`));
r = await one(db, `select i.status, (select count(*) from public.order_lines where order_id='${order.id}') c
                   from public.items i where i.id='${big.id}'`);
check("and it is still sold, still on the order", r.status === "sold" && num(r.c) === 2, `${r.status}, ${r.c} lines`);

/**
 * The reason this is a stored document and not a view over `orders`.
 *
 * Rename the machine after the customer has walked out with the paper. A
 * re-rendered invoice would now describe a machine by a name that was never on
 * their copy — silently, and visibly only to them.
 */
await db.exec(`update public.items set title = 'Renamed After The Fact' where id = '${big.id}'`);
stored = await one(db, `select document d from public.order_invoices where number = '${doc.number}'`);
check("renaming the machine afterwards does not rewrite the invoice already handed over",
      !JSON.stringify(stored.d).includes("Renamed After The Fact"),
      stored.d.lines.map((l) => l.description).join(" | "));

console.log("\nCORRECTING IT, AND CANCELLING IT");
check("a paid order cannot be edited back into a draft",
      await refuses(db, `update public.orders set status='draft' where id='${order.id}'`));

await db.exec(`select public.reopen_order('${order.id}')`);
rows = await all(db, `select i.status, i.sale_price_cents s from public.order_lines l
                      join public.items i on i.id=l.item_id where l.order_id='${order.id}'`);
check("reopening un-sells the machines and the achieved price goes with the sale",
      rows.every((x) => x.status === "reserved" && x.s === null));
r = await one(db, `select status, paid_at, sold_total_cents t from public.orders where id='${order.id}'`);
check("and the order is open again carrying no payment", r.status === "draft" && !r.paid_at && r.t === null);

/**
 * The proforma, on an order that is open again and carrying no agreed figure.
 *
 * This is the shape somebody paying by EFT actually needs — a document with the
 * banking details on it to pay AGAINST — and it is the branch where
 * sold_total_cents is null, so the asking price is what gets asked for. Its own
 * number series, so a gap in the invoice run is never explained as "that one
 * was a quote".
 */
r = await one(db, issue("invoice"));
const correctedBeforePayment = await one(db, `select document d from public.order_invoices where id='${r.issue_invoice.id}'`);
check("a correction retains the actual payment and shows the revised balance",
  correctedBeforePayment.d.received_cents === 4_615_000 && correctedBeforePayment.d.balance_cents === 500_000);
r = await one(db, issue("proforma"));
check("a proforma gets its own series, not a number out of the invoice run",
      r.issue_invoice.number === "PRO-0001", r.issue_invoice.number);
check("and with nothing agreed yet it asks for the asking price plus the delivery",
      num(r.issue_invoice.total_cents) === 5_115_000, `R${num(r.issue_invoice.total_cents) / 100}`);

await db.exec(`select public.confirm_order_paid('${order.id}', 4500000, 'bank_transfer', 'EFT-9')`);

/**
 * Correcting a document that has left the building is a second document that
 * says so, never an edit to the first. Same posture as the note reopen_order()
 * writes onto the customer's timeline.
 */
r = await one(db, issue("invoice"));
check("a corrected sale has already issued a fresh invoice automatically",
      r.issue_invoice.number !== doc.number && r.issue_invoice.reused === true, r.issue_invoice.number);
const revisedRow = await one(db, `select supersedes,document from public.order_invoices where id='${r.issue_invoice.id}'`);
check("and the new one records which document it replaces", revisedRow.supersedes !== null);
r = await one(db, `select count(*) c from public.order_invoices where order_id='${order.id}'`);
const documentsBeforeCancellation = num(r.c);
check("original, corrected and proforma documents are all still on the record", documentsBeforeCancellation === 4, `${r.c}`);

await db.exec(`select public.void_order('${order.id}', 'Finance fell through')`);

check("a cancelled sale has nothing left to invoice", await refuses(db, issue("invoice")));
r = await one(db, `select count(*) c from public.order_invoices where order_id='${order.id}'`);
check("but the documents already issued survive the cancellation", num(r.c) === documentsBeforeCancellation, `${r.c}`);

rows = await all(db, `select i.status, i.sale_price_cents s, i.sold_at from public.order_lines l
                      join public.items i on i.id=l.item_id where l.order_id='${order.id}'`);
check("cancelling puts the machines back and clears what they sold for",
      rows.every((x) => x.status === "listed" && x.s === null && x.sold_at === null));

const revenueEnd = num((await one(db, `select coalesce(sum(revenue_cents),0) r from public.money_by_month
                                       where month = date_trunc('month', now())::date`)).r);
check("and the reports are back where they started", revenueEnd === revenueBefore,
      `R${revenueEnd / 100} vs R${revenueBefore / 100}`);

r = await one(db, `select count(*) c from public.lead_events where lead_id='${lead.id}' and kind='purchased'`);
check("both 'purchased' entries survive — a timeline is what happened", num(r.c) === 2, `${r.c}`);
rows = await all(db, `select body from public.lead_events where lead_id='${lead.id}' and kind='note'`);
check("reopening explained itself, so two purchases do not read as two sales",
      rows.some((x) => /reopened to correct/.test(x.body)), rows.map((x) => x.body).join(" | "));
check("and the cancellation gave its reason",
      rows.some((x) => /Finance fell through/.test(x.body)));

console.log("\nA MACHINE FROM THE WORKSHOP");
/**
 * The one that was quietly wrong until 20260819110100.
 *
 * A machine still in pieces on the bench can be sold — somebody sees it and
 * wants it, and refusing that would be the software disagreeing with the
 * business. What must not happen is the machine coming back marked "For sale"
 * when the sale falls through, because then the board is telling the workshop
 * something the workshop knows to be untrue.
 */
const bench = await one(db, `
  insert into public.items (title, category_id, condition_grade, list_price_cents,
                            retail_price_cents, description, status)
  values ('Half stripped', '${category}', 'C', 800000, 1600000,
          'A machine that is in the workshop, described at some length here.', 'refurbishing')
  returning id, sku`);

const bench_order = await one(db, "insert into public.orders (status,sale_plan) values ('draft','immediate') returning id, code");
await db.exec(`select public.add_order_line('${bench_order.id}', '${bench.sku}')`);

r = await one(db, `select status from public.items where id='${bench.id}'`);
check("a machine in the workshop can still be put on an order", r.status === "reserved", r.status);
r = await one(db, `select held_from_status h from public.order_lines where item_id='${bench.id}'`);
check("and the line writes down where it came from", r.h === "refurbishing", r.h);

await db.exec(`select public.void_order('${bench_order.id}', 'They went away to think about it')`);
r = await one(db, `select status from public.items where id='${bench.id}'`);
check("cancelling puts it back IN THE WORKSHOP, not on sale", r.status === "refurbishing", r.status);

/** A line written before the column existed still has to be safe to cancel. */
const legacy = await make("Legacy", 500000, 100000, 0);
const legacy_order = await one(db, "insert into public.orders (status,sale_plan) values ('draft','immediate') returning id");
await db.exec(`select public.add_order_line('${legacy_order.id}', '${legacy.sku}')`);
await db.exec(`update public.order_lines set held_from_status = null where item_id='${legacy.id}'`);
await db.exec(`select public.void_order('${legacy_order.id}', 'Nobody remembers')`);
r = await one(db, `select status from public.items where id='${legacy.id}'`);
check("a line that remembers nothing falls back to For sale, as it always did",
      r.status === "listed", r.status);

console.log("\nTAKING A MACHINE OFF");
{
  const off = await make("Comes off again", 700_000, 200_000, 0);
  const draft = await one(db, "insert into public.orders (status,sale_plan) values ('draft','immediate') returning id");
  await db.exec(`select public.add_order_line('${draft.id}', '${off.sku}')`);
  r = await one(db, `select public.remove_order_line('${draft.id}', '${off.id}') x`);
  check("taking a machine off an open order says where it went", r.x.status === "listed" && r.x.sku === off.sku, JSON.stringify(r.x));
  r = await one(db, `select i.status, (select count(*) from public.order_lines where order_id='${draft.id}') c
                     from public.items i where i.id='${off.id}'`);
  check("the line is gone and the machine is back on the shelf", r.status === "listed" && num(r.c) === 0, `${r.status}, ${r.c} lines`);
  check("taking it off twice is refused rather than ignored",
        await refuses(db, `select public.remove_order_line('${draft.id}', '${off.id}')`));

  /**
   * Sold by hand while it sat on the order. Not on any other order, so the
   * clash check never saw it; confirm_order_paid() would have re-sold it.
   */
  await db.exec(`select public.add_order_line('${draft.id}', '${off.sku}')`);
  await db.exec(`update public.orders set lead_id='${lead.id}' where id='${draft.id}'`);
  check("a listing stage edit cannot sell a customer's held unit", await refuses(db, `update public.items set status='sold' where id='${off.id}'`));
  // Simulate privileged corruption to retain the final payment guard check.
  await db.exec(`update public.item_units set status='sold',current_order_line_id=null where item_id='${off.id}'`);
  let refusal = "";
  try { await db.exec(`select public.confirm_order_paid('${draft.id}', 600000, 'card_machine', null)`); }
  catch (error) { refusal = String(error.message); }
  check("a sale refuses a machine that was sold by hand while it sat on the order, and names it",
        refusal.includes(off.sku) && /no longer held/.test(refusal), refusal);
  r = await one(db, `select status from public.orders where id='${draft.id}'`);
  check("and the order stays open", r.status === "draft", r.status);
  r = await one(db, `select public.remove_order_line('${draft.id}', '${off.id}') x`);
  check("taking the sold machine off leaves it sold rather than un-selling it", r.x.status === "sold", JSON.stringify(r.x));
}

console.log("\nMONEY IN WORDS");
for (const [cents, text] of [[40000, "R400"], [120240, "R1202.40"], [4938, "R49.38"], [5, "R0.05"], [0, "R0"]]) {
  r = await one(db, `select app.rands_text(${cents}) t`);
  check(`${cents} cents reads ${text}`, r.t === text, r.t);
}

console.log("\nTHE WORKSHOP IS NOT A SHOPFRONT");
/**
 * 20260820100000. A machine on the bench has no settled price — the repair is
 * not costed until it is finished — so it does not go on the website, and one
 * that goes BACK to the bench comes off it.
 */
const bench2 = await make("Back to the bench", 900_000, 300_000, 0);
r = await one(db, `select published_at p from public.items where id='${bench2.id}'`);
check("a machine for sale is on the website", r.p !== null);

await db.exec(`update public.items set status = 'refurbishing' where id='${bench2.id}'`);
r = await one(db, `select status, published_at p from public.items where id='${bench2.id}'`);
check("sending it back to the workshop takes it off the website",
      r.status === "refurbishing" && r.p === null, `${r.status}, published_at=${r.p}`);

check("and it cannot be put back up while it is in there",
      await refuses(db, `update public.items set published_at = now() where id='${bench2.id}'`));

await db.exec(`update public.items set status = 'listed' where id='${bench2.id}'`);
await db.exec(`update public.items set published_at = now() where id='${bench2.id}'`);
r = await one(db, `select published_at p from public.items where id='${bench2.id}'`);
check("tapping For sale once it is priced puts it back on the same page", r.p !== null);

console.log("\nFIRST PUBLIC PRODUCT ADDRESSES");
{
  async function intake() {
    const { id } = await one(db, `insert into public.items default values returning id`);
    await db.exec(`update public.items set title='Single door display freezer', category_id='${category}',
      condition_grade='B', description='Used single door display freezer in good working condition.',
      list_price_cents=352075, status='listed' where id='${id}'`);
    await db.exec(`insert into public.item_media (item_id, kind, storage_path)
      values ('${id}', 'photo', 't/${id}.jpg')`);
    return id;
  }

  const draft = await intake();
  const duplicate = await intake();
  check("the completed draft remains private until published",
    !(await one(db, `select slug from public.public_items where id='${draft}'`)));
  for (const id of [draft, duplicate]) {
    await db.exec(`update public.items set published_at=now() where id='${id}'`);
  }
  check("a new listing's address uses the title instead of Untitled item",
    (await one(db, `select slug from public.public_items where id='${draft}'`))?.slug === "single-door-display-freezer");
  check("a second listing with the same title has its own address",
    (await one(db, `select slug from public.public_items where id='${duplicate}'`))?.slug === "single-door-display-freezer-2");

  const oldListing = await intake();
  await db.exec(`update public.items set published_at=now(), slug='untitled-item-4242' where id='${oldListing}'`);
  await db.exec(`update public.items set status='refurbishing' where id='${oldListing}'`);
  await db.exec(`update public.items set title='Updated display freezer', status='listed' where id='${oldListing}'`);
  await db.exec(`update public.items set published_at=now() where id='${oldListing}'`);
  check("an older placeholder address survives removal, renaming and relisting",
    (await one(db, `select slug from public.public_items where id='${oldListing}'`))?.slug === "untitled-item-4242");
}

// ---------------------------------------------------------------------------
// A hire, end to end
// ---------------------------------------------------------------------------
console.log("\nA HIRE, END TO END");

/**
 * The rule, pinned to its TypeScript twin over the cases that matter: the
 * worked example from the brief, the boundary either side of day 7, a price
 * that does not divide cleanly, and a machine with no price at all.
 */
for (const [list, days] of [
  [1_000_000, 1], [1_000_000, 3], [1_000_000, 7], [1_000_000, 8], [1_000_000, 10],
  [1_000_000, 30], [1_234_500, 10], [1_234_567, 9], [0, 10], [99, 8],
]) {
  r = await one(db, `select public.hire_fee_cents(${list}, ${days}) f`);
  check(`hire fee for R${list / 100} × ${days} days matches hireFeeCents()`,
        num(r.f) === hireFeeCents(list, days), `${r.f} vs ${hireFeeCents(list, days)}`);
}
r = await one(db, "select public.hire_fee_cents(1000000, 10) f");
check("R10 000 for 10 days is R3 820, as specified", num(r.f) === 382_000, `R${num(r.f) / 100}`);
r = await one(db, "select app.hire_days('2026-09-01', '2026-09-01') one, app.hire_days('2026-09-01', '2026-09-10') ten");
check("out and back on the same day is one day, not zero", num(r.one) === 1 && num(r.ten) === 10);

const tenK = await make("Ten thousand", 1_000_000, 400_000, 50_000);
const odd = await make("Odd price", 1_234_500, 400_000, 50_000);
const hirer = await one(db, `insert into public.leads (full_name, email, source)
                             values ('Hirer', 'h@schema.test', 'walk_in') returning id`);

const hire = await one(db, "insert into public.orders (status, kind) values ('draft', 'hire') returning id, code");
await db.exec(`select public.add_order_line('${hire.id}', '${tenK.sku}')`);
await db.exec(`select public.add_order_line('${hire.id}', '${odd.sku}')`);
check("purchase option requires the customer before switching", await refuses(db, `select public.choose_purchase_option('${hire.id}','immediate')`));
await db.exec(`update public.orders set lead_id='${hirer.id}' where id='${hire.id}'`);
await db.exec(`select public.choose_purchase_option('${hire.id}','payjustnow')`);
r = await one(db, `select kind,sale_plan,purchase_option,payment_method,(select count(*) from public.order_lines where order_id='${hire.id}') n from public.orders where id='${hire.id}'`);
check("PayJustNow persists the sale option and keeps both stock holds",r.kind==='sale' && r.sale_plan==='immediate' && r.purchase_option==='payjustnow' && r.payment_method===null && num(r.n)===2);
await db.exec(`select public.choose_purchase_option('${hire.id}','layby')`);
r = await one(db, `select sale_plan,payment_method,plan_confirmed_at from public.orders where id='${hire.id}'`);
check("choosing lay-by clears PayJustNow without confirming an agreement",r.sale_plan==='layby' && r.payment_method===null && r.plan_confirmed_at===null);
await db.exec(`select public.choose_purchase_option('${hire.id}','hire')`);
r = await one(db, `select kind,sale_plan from public.orders where id='${hire.id}'`);
check("hire can be chosen after products without stale sale terms",r.kind==='hire' && r.sale_plan===null);
check("unknown purchase options are rejected",await refuses(db, `select public.choose_purchase_option('${hire.id}','unknown')`));


check("a hire cannot be paid without its dates",
      await refuses(db, `select public.confirm_hire_paid('${hire.id}', 'card_machine', null)`));
check("the dates cannot be the wrong way round",
      await refuses(db, `update public.orders set hire_start='2026-09-10', hire_end='2026-09-01' where id='${hire.id}'`));
await db.exec(`update public.orders set hire_start='2026-09-01', hire_end='2026-09-10', sold_total_cents = 1
               where id='${hire.id}'`);
r = await one(db, `select sold_total_cents t from public.orders where id='${hire.id}'`);
check("a draft hire recomputes the total instead of accepting a typed amount", num(r.t) === 382_000 + hireFeeCents(1_234_500,10), String(r.t));

check("the sale RPC refuses a hire",
      await refuses(db, `select public.confirm_order_paid('${hire.id}', 382000, 'card_machine', null)`));
check("the hire RPC refuses a sale",
      await refuses(db, `select public.confirm_hire_paid('${order.id}', 'card_machine', null)`));

/**
 * A machine sold by hand while the hire was open used to be skipped by the
 * "leave it where they put it" branch and go out on a paid hire anyway.
 */
{
  const byHand = await make("Sold by hand", 500_000, 100_000, 0);
  await db.exec(`select public.add_order_line('${hire.id}', '${byHand.sku}')`);
  check("a listing stage edit cannot sell a unit held by a hire", await refuses(db, `update public.items set status='sold' where id='${byHand.id}'`));
  await db.exec(`update public.item_units set status='sold',current_order_line_id=null where item_id='${byHand.id}'`);
  let refusal = "";
  try { await db.exec(`select public.confirm_hire_paid('${hire.id}', 'card_machine', null)`); }
  catch (error) { refusal = String(error.message); }
  check("a hire refuses a machine that was sold by hand while it sat on the order, and names it",
        refusal.includes(byHand.sku) && /no longer held/.test(refusal), refusal);
  r = await one(db, `select status from public.orders where id='${hire.id}'`);
  check("and the hire stays open", r.status === "draft", r.status);
  await db.exec(`select public.remove_order_line('${hire.id}', '${byHand.id}')`);
}

const hireRevenueBefore = num((await one(db, `select coalesce(sum(revenue_cents),0) r from public.money_by_month`)).r);
await db.exec(`select public.confirm_hire_paid('${hire.id}', 'card_machine', 'SLIP-H1')`);

const expectedOdd = hireFeeCents(1_234_500, 10);
r = await one(db, `select status, sold_total_cents t, charged_total_cents c from public.orders where id='${hire.id}'`);
check("the hire total is computed from the dates and the asking prices",
      r.status === "paid" && num(r.t) === 382_000 + expectedOdd, `R${num(r.t) / 100}`);
rows = await all(db, `select i.status, i.sale_price_cents s, i.sold_at, i.published_at, i.website_availability, l.sold_price_cents ls
                      from public.order_lines l join public.items i on i.id=l.item_id
                      where l.order_id='${hire.id}' order by l.position`);
check("each line records what that machine earned", num(rows[0].ls) === 382_000 && num(rows[1].ls) === expectedOdd);
check("the hired machines remain visible as Coming back soon and are NOT sold",
      rows.every((x) => x.status === "reserved" && x.s === null && x.sold_at === null && x.published_at && x.website_availability === "on_hire"),
      rows.map((x) => x.status).join(","));
const hireRevenueAfter = num((await one(db, `select coalesce(sum(revenue_cents),0) r from public.money_by_month`)).r);
check("the per-machine money views did not count a hire as a sale", hireRevenueAfter === hireRevenueBefore);
r = await one(db, `select status from public.leads where id='${hirer.id}'`);
check("the hirer became a customer — money changed hands", r.status === "customer", r.status);
r = await one(db, "select summary from public.activity_log where entity='order' and action='status_changed' order by created_at desc limit 1");
check("the activity log says it was a hire", /hire 10 days/.test(r.summary), r.summary);

const other = await one(db, "insert into public.orders (status,sale_plan) values ('draft','immediate') returning id");
check("a machine out on hire cannot go on another order",
      await refuses(db, `select public.add_order_line('${other.id}', '${tenK.sku}')`));
rows = await all(db, `select on_order from public.search_sellable_items('${tenK.sku}', 5, null)`);
check("and the picker says which order it is out on", rows[0]?.on_order === hire.code, String(rows[0]?.on_order));

// The invoice for a hire: one line per machine at its fee, no discount line.
await db.exec(`select public.issue_invoice('${hire.id}', 'invoice', '${issuer()}'::jsonb)`);
stored = await one(db, `select document d, total_cents t from public.order_invoices
                        where order_id='${hire.id}' order by issued_at desc limit 1`);
{
  const doc = typeof stored.d === "string" ? JSON.parse(stored.d) : stored.d;
  check("the hire invoice adds up", checkInvoiceTotals(doc) === null, checkInvoiceTotals(doc) ?? "");
  check("it carries the period", doc.hire?.days === 10 && doc.hire?.start === "2026-09-01", JSON.stringify(doc.hire));
  check("there is no discount line on a hire", doc.adjustment_cents === 0 && doc.lines.length === 2);
  // R12 345 asks R493.80 a day. Rounded to whole rands, the words on the line
  // disagreed with the figures beside them.
  check("a daily rate with cents in it is printed with the cents",
        doc.lines.some((l) => l.description.includes("7 x R493.80 + 3 x R419.73")),
        doc.lines.map((l) => l.description).join(" | "));
  check("and whole-rand daily rates are also printed to two decimals",
        doc.lines.some((l) => l.description.includes("7 x R400.00 + 3 x R340.00")),
        doc.lines.map((l) => l.description).join(" | "));
  check("and it asks for exactly what the order says the customer pays",
        num(stored.t) === num((await one(db, `select charged_total_cents c from public.orders where id='${hire.id}'`)).c));
}

check("a sale cannot be 'returned'",
      await refuses(db, `select public.return_hire('${order.id}')`));
await db.exec(`select public.return_hire('${hire.id}')`);
rows = await all(db, `select i.status from public.order_lines l join public.items i on i.id=l.item_id where l.order_id='${hire.id}'`);
check("returning puts the machines back where they came from", rows.every((x) => x.status === "listed"), rows.map((x) => x.status).join(","));
r = await one(db, `select hire_returned_at ret, status, sold_total_cents t from public.orders where id='${hire.id}'`);
check("the hire is stamped returned and still paid", r.ret !== null && r.status === "paid" && num(r.t) === 382_000 + expectedOdd);
check("it cannot be returned twice", await refuses(db, `select public.return_hire('${hire.id}')`));
let reopenRefusal = "";
try { await db.exec(`select public.reopen_order('${hire.id}')`); } catch (error) { reopenRefusal = String(error.message); }
check("a returned hire cannot be reopened, and says so in words rather than a constraint name",
      /returned hire cannot be reopened/.test(reopenRefusal) && !/orders_returned_means_paid/.test(reopenRefusal), reopenRefusal);
await db.exec(`select public.add_order_line('${other.id}', '${tenK.sku}')`);
r = await one(db, `select count(*) c from public.order_lines where order_id='${other.id}'`);
check("a returned machine can go out again on another order", num(r.c) === 1);
rows = await all(db, `select on_order from public.search_sellable_items('${odd.sku}', 5, null)`);
check("and the picker no longer names the finished hire", rows[0]?.on_order === null, String(rows[0]?.on_order));

console.log("\nTHE PICKER");
rows = await all(db, `select sku, rank from public.search_sellable_items('${typed}', 10, null)`);
check("a typed code finds the machine and outranks everything else",
      rows[0]?.sku === big.sku && rows[0]?.rank === 0, rows.map((x) => `${x.sku}#${x.rank}`).join(" "));
rows = await all(db, `select id from public.search_everything('${typed}', 10)`);
check("and the command palette finds it too", rows.some((x) => x.id === big.id), `${rows.length} hits`);

console.log("\nPRODUCT SEGMENTS");
check("new products require a segment", !validSegments([]));
check("unknown and repeated segments are rejected", !validSegments(["unknown"]) && !validSegments(["homestaging", "homestaging"]));
check("both segments can be selected", validSegments(["homestaging", "industrial-kitchen"]));
check("legacy products retain their category segment", itemSegments({}, "homestaging").join() === "homestaging");
check("explicit selection takes precedence over category", itemSegments({ segments: ["industrial-kitchen"] }, "homestaging").join() === "industrial-kitchen");
check("malformed selection cannot leak into a segment", itemSegments({ segments: [] }, "industrial-kitchen").length === 0);
check("shared products belong to both catalogues", itemSegments({ segments: ["homestaging", "industrial-kitchen"] }).length === 2);

console.log("\nTRACKED STOCK QUANTITY");
const quantityItem = await make("Quantity test",10000,0,0);
r = await one(db, `select stock_quantity from public.items where id='${quantityItem.id}'`);
check("existing stock has no invented quantity", r.stock_quantity === null);
await db.exec(`update public.items set stock_quantity=12 where id='${quantityItem.id}'`);
r = await one(db, `select stock_quantity from public.items where id='${quantityItem.id}'`);
check("manual quantity persists", r.stock_quantity === 12);
check("negative quantities are rejected", await refuses(db, `update public.items set stock_quantity=-1 where id='${quantityItem.id}'`));
await db.exec(`update public.items set stock_quantity=0 where id='${quantityItem.id}'`);
r = await one(db, `select stock_quantity from public.items where id='${quantityItem.id}'`);
check("zero quantity is allowed", r.stock_quantity === 0);
r = await one(db, `select has_column_privilege('anon', 'public.items', 'stock_quantity', 'select') allowed`);
check("anonymous readers cannot read internal quantities", r.allowed === false);
r = await one(db, `select count(*) n from information_schema.columns where table_schema='public' and table_name='public_items' and column_name='stock_quantity'`);
check("public catalogue excludes the internal total count", num(r.n) === 0);

console.log("\nSALE PLANS AND RECEIPTS");
const plannedItem = await make('Plan item', 100000, 10000, 0);
const planned = await one(db, `insert into public.orders(status,lead_id) values ('draft','${hirer.id}') returning id`);
await db.exec(`select public.add_order_line('${planned.id}','${plannedItem.sku}')`);
check('a new sale requires an explicit choice of terms', await refuses(db, `select public.confirm_order_paid('${planned.id}',100000,'bank_transfer','REF')`));
await db.exec(`select public.save_sale_plan('${planned.id}','layby',100000,'2026-01-31',3,31,10000,null)`);
r=await one(db, `select plan_final_due::text, status from public.orders where id='${planned.id}'`);
check('month-end lay-by ends on the last real day of the month', String(r.plan_final_due).startsWith('2026-04-30'));
check('confirming terms does not claim payment', r.status==='draft');
check('plan cannot bypass actual receipts via old full-payment RPC', await refuses(db, `select public.confirm_order_paid('${planned.id}',100000,'bank_transfer','REF')`));
check('confirmed agreements cannot switch purchase option',await refuses(db, `select public.choose_purchase_option('${planned.id}','hire')`));
check('confirmed terms cannot be silently repriced', await refuses(db, `update public.orders set sold_total_cents=90000 where id='${planned.id}'`));
check('confirmed plan items cannot be removed', await refuses(db, `select public.remove_order_line('${planned.id}','${plannedItem.id}')`));
const receiptId = (await one(db, 'select gen_random_uuid() id')).id;
const receiptSql = `select public.record_order_receipt('${planned.id}',12000,'bank_transfer','PLAN-1','2026-02-28','${receiptId}',false)`;
await db.exec(receiptSql); await db.exec(receiptSql);
r=await one(db, `select count(*) n,sum(amount_cents) total from public.order_receipts where order_id='${planned.id}'`);
check('retrying the same receipt records money once', num(r.n)===1 && num(r.total)===12000);
check('idempotency key cannot be reused for another amount', await refuses(db, `select public.record_order_receipt('${planned.id}',20000,'bank_transfer','PLAN-1','2026-02-28','${receiptId}',false)`));
check('overpayment is refused', await refuses(db, `select public.record_order_receipt('${planned.id}',99000,'bank_transfer','PLAN-2','2026-03-01',gen_random_uuid(),false)`));
check('future payment is refused', await refuses(db, `select public.record_order_receipt('${planned.id}',100,'bank_transfer','PLAN-2','2099-01-01',gen_random_uuid(),false)`));
const terms = {sale_plan:'layby',plan_start:'2026-01-31',plan_months:3,plan_payment_day:31,plan_deposit_cents:10000,plan_final_due:'2026-04-30',plan_confirmed_at:'2026-01-31'};
check('receipt amounts keep cents visible', paymentAmount(33334).includes('333,34'));
const roundedSchedule = planBalance({...terms,plan_deposit_cents:0},100000,[]).schedule;
check('rounding is absorbed by the final instalment', roundedSchedule[1].target===33334 && roundedSchedule[2].target===66668 && roundedSchedule[3].target===100000);
const balancePreview = planBalance(terms,100000,[{amount_cents:12000,entry_kind:'payment'}],'2026-02-28');
check('a small partial payment leaves overdue money visible', balancePreview.due===28000 && balancePreview.balance===88000 && balancePreview.next.date==='2026-02-28');
await db.exec(`select public.record_order_receipt('${planned.id}',88000,'payjustnow','PLAN-3','2026-03-01',gen_random_uuid(),false)`);
r=await one(db, `select status from public.orders where id='${planned.id}'`);
check('exact final payment completes the sale',r.status==='paid');
r=await one(db, `select status from public.items where id='${plannedItem.id}'`);
check('only full payment marks the item sold',r.status==='sold');
check('paid plans cannot reopen and lose ledger alignment',await refuses(db, `select public.reopen_order('${planned.id}')`));

const reservedItem=await make('Reserved item',100000,10000,0);
const reserved=await one(db, `insert into public.orders(status,lead_id) values ('draft','${hirer.id}') returning id`);
await db.exec(`select public.add_order_line('${reserved.id}','${reservedItem.sku}')`);
check('reservation requires the agreed 50 percent deposit',await refuses(db, `select public.save_sale_plan('${reserved.id}','reservation',100000,'2026-01-31',null,null,20000,null)`));
await db.exec(`select public.save_sale_plan('${reserved.id}','reservation',100000,'2026-01-31',null,null,50000,null)`);
r=await one(db,`select plan_final_due::text from public.orders where id='${reserved.id}'`);
check('reservation due date is exactly seven days later',String(r.plan_final_due).startsWith('2026-02-07'));
await db.exec(`select public.record_order_receipt('${reserved.id}',50000,'bank_transfer','RES-1','2026-01-31',gen_random_uuid(),false)`);
check('an agreement with receipts cannot be deleted',await refuses(db,`delete from public.orders where id='${reserved.id}'`));
await db.exec(`select public.void_order('${reserved.id}','Customer cancelled')`);
r=await one(db,`select status from public.items where id='${reservedItem.id}'`);
check('cancellation releases reserved stock',r.status==='listed');
r=await one(db,`select count(*) n from public.order_receipts where order_id='${reserved.id}'`);
check('cancellation preserves received money',num(r.n)===1);
check('cannot record more refunds than receipts',await refuses(db,`select public.record_order_receipt('${reserved.id}',60000,'bank_transfer','REFUND','2026-02-01',gen_random_uuid(),true)`));
await db.exec(`select public.record_order_receipt('${reserved.id}',50000,'bank_transfer','REFUND','2026-02-01',gen_random_uuid(),true)`);
r=await one(db,`select sum(case when entry_kind='payment' then amount_cents else -amount_cents end) net from public.order_receipts where order_id='${reserved.id}'`);
check('actual refund clears amount owed without deleting history',num(r.net)===0);
check('anonymous cannot read receipts',!(await one(db,`select has_table_privilege('anon','public.order_receipts','select') allowed`)).allowed);
check('staff cannot insert receipts outside the validating RPC',!(await one(db,`select has_table_privilege('authenticated','public.order_receipts','insert') allowed`)).allowed);
check('staff cannot change purchase option outside RPC',!(await one(db,`select has_column_privilege('authenticated','public.orders','purchase_option','update') allowed`)).allowed);
check('staff cannot change terms outside the validating RPC',!(await one(db,`select has_column_privilege('authenticated','public.orders','sale_plan','update') allowed`)).allowed);
check('new condition sorts above like new for matching', (await one(db, `select 'N'::public.condition_grade < 'A'::public.condition_grade ok`)).ok);
await db.exec(`set role authenticated`);
const staffDraft = await one(db, "insert into public.orders(status) values('draft') returning id");
await db.exec(`select public.save_sale_plan('${staffDraft.id}','immediate')`);
check('approved staff can open and choose terms through the real grants', (await one(db, `select sale_plan from public.orders where id='${staffDraft.id}'`)).sale_plan==='immediate');
check('direct API cannot bypass plan validation',await refuses(db,`update public.orders set plan_confirmed_at=now() where id='${staffDraft.id}'`));
r=await one(db,`select count(*) n from public.order_receipts where order_id='${reserved.id}'`);
check('approved staff can read receipts through RLS',num(r.n)===2);
await db.exec(`reset role`);
await db.exec(`set request.jwt.claim.sub = '00000000-0000-0000-0000-000000000000'; set role authenticated`);
r=await one(db,`select count(*) n from public.order_receipts`);
check('unapproved authenticated user cannot read receipts',num(r.n)===0);
check('unapproved user cannot choose purchase option',await refuses(db,`select public.choose_purchase_option('${staffDraft.id}','immediate')`));
check('unapproved user cannot call payment RPC',await refuses(db,`select public.record_order_receipt('${reserved.id}',100,'bank_transfer','X','2026-02-01',gen_random_uuid(),true)`));
await db.exec(`reset role`);

console.log('\nCHARGES, SETTLEMENT AND AVAILABILITY');
await signIn(db);
const dateSA = (await one(db,"select (now() at time zone 'Africa/Johannesburg')::date::text d")).d;
const testBuyer = await one(db,"insert into public.leads(full_name,email,source) values('Test Customer','charge-check@example.test','marketplace') returning id");
const newAgreement = async (name, price, option) => {
  const item = await make(name,price,0,0);
  const o = await one(db,`insert into public.orders(lead_id) values('${testBuyer.id}') returning id`);
  await db.exec(`select public.add_order_line('${o.id}',null,'${item.id}'); select public.choose_purchase_option('${o.id}','${option}')`);
  return { item, id:o.id };
};
const latestDocument = async id => (await one(db,`select document d,id from public.order_invoices where order_id='${id}' order by issued_at desc,number desc limit 1`));
const installation = async (id,quote=null,accepted=false) => {
  await db.exec(`select public.set_order_installation('${id}',${quote ?? 'null'},${accepted})`);
};
const receipt = async (id,amount,refund=false,method='bank_transfer',date=dateSA,request=null) => {
  const key = request ?? (await one(db,'select gen_random_uuid() id')).id;
  await db.exec(`select public.record_order_receipt('${id}',${amount},'${method}','Test Customer','${date}','${key}',${refund})`);
  return key;
};
const balanceFor = async id => {
  const o=await one(db,`select *,plan_start::text as plan_start,plan_final_due::text as plan_final_due from public.orders where id='${id}'`);
  const payments=await all(db,`select * from public.order_receipts where order_id='${id}'`);
  return { order:o, payments, ...planBalance(o,num(o.charged_total_cents),payments) };
};

const reservation=await newAgreement('Reservation payment example',20_000,'reservation');
await db.exec(`select public.save_sale_plan('${reservation.id}','reservation',20000,'${dateSA}',null,null,10000,null); select public.issue_invoice('${reservation.id}','proforma','${issuer()}'::jsonb)`);
const originalProforma=await latestDocument(reservation.id);
await receipt(reservation.id,10_000);
let settled=await balanceFor(reservation.id);
let currentDoc=await latestDocument(reservation.id);
check('a recorded deposit automatically revises invoice payments and outstanding balance',currentDoc.d.total_cents===20_000 && currentDoc.d.received_cents===10_000 && currentDoc.d.balance_cents===10_000 && checkInvoiceTotals(currentDoc.d)===null);
check('the originally issued proforma stays unchanged',(await one(db,`select document d from public.order_invoices where id='${originalProforma.id}'`)).d.received_cents===0);
check('the reservation stays visible but unavailable',(await one(db,`select availability from public.public_items where id='${reservation.item.id}'`)).availability==='reserved');
const dueDate=settled.order.plan_final_due;
const dayAfterDue=new Date(`${dueDate}T12:00:00Z`); dayAfterDue.setUTCDate(dayAfterDue.getUTCDate()+1);
check('a deadline today is due but not yet overdue',planBalance(settled.order,20_000,settled.payments,dueDate).overdue===0);
const past=planBalance(settled.order,20_000,settled.payments,dayAfterDue.toISOString().slice(0,10));
check('after the reservation deadline the unpaid balance is overdue with its date',past.overdue===10_000 && past.overdueDate===dueDate);
const retryKey=await receipt(reservation.id,5_000);
await receipt(reservation.id,5_000,false,'bank_transfer',dateSA,retryKey);
settled=await balanceFor(reservation.id);
check('a retried payment is counted once and reduces the overdue amount',settled.received===15_000 && planBalance(settled.order,20_000,settled.payments,dayAfterDue.toISOString().slice(0,10)).overdue===5_000);
await receipt(reservation.id,5_000);
currentDoc=await latestDocument(reservation.id);
check('final payment automatically updates the invoice to fully paid',currentDoc.d.balance_cents===0 && currentDoc.d.received_cents===20_000 && checkInvoiceTotals(currentDoc.d)===null);
check('PayJustNow is refused as a refund method',await refuses(db,`select public.record_order_receipt('${reservation.id}',100,'payjustnow','X','${dateSA}',gen_random_uuid(),true)`));

const lay=await newAgreement('Lay-by reminder',100_000,'layby');
await db.exec(`select public.save_sale_plan('${lay.id}','layby',100000,'2026-01-31',2,31,10000,null)`);
await receipt(lay.id,10_000,false,'bank_transfer','2026-01-31');
settled=await balanceFor(lay.id);
const layDue=planBalance(settled.order,100_000,settled.payments,'2026-03-01');
check('lay-by uses the last day of short months and only the unpaid instalment is overdue',layDue.overdue===45_000 && layDue.overdueDate==='2026-02-28');
check('lay-by stock is hidden from the storefront',!(await one(db,`select count(*) n from public.public_items where id='${lay.item.id}'`)).n);
await db.exec('set role anon');
check('hidden stock and its media cannot be read through the anonymous base API',num((await one(db,`select count(*) n from public.items where id='${lay.item.id}'`)).n)===0 && num((await one(db,`select count(*) n from public.public_item_media where item_id='${lay.item.id}'`)).n)===0);
check('anonymous callers cannot change installation quotes',await refuses(db,`select public.set_order_installation('${lay.id}',100,true)`));
await db.exec('reset role');
await db.exec(`select public.void_order('${lay.id}','Test cancellation')`);
check('cancelling lay-by returns complete stock to the website as available',(await one(db,`select availability from public.public_items where id='${lay.item.id}'`)).availability==='available');
await receipt(lay.id,10_000,true,'bank_transfer');
check('a cancelled lay-by refund retains its history and settles the amount to return',(await balanceFor(lay.id)).received===0);

const revisedLayby = await newAgreement('Lay-by price correction',65_000,'layby');
const secondLaybyItem = await make('Second article on the lay-by',35_000,0,0);
await db.exec(`select public.add_order_line('${revisedLayby.id}',null,'${secondLaybyItem.id}')`);
const revisedLine = await one(db,`select id,unit_code from public.order_lines
  where order_id='${revisedLayby.id}' and item_id='${revisedLayby.item.id}'`);
const reviseLaybyPrice = cents => `select public.set_order_line_price('${revisedLayby.id}','${revisedLine.id}',${cents})`;
await db.exec(reviseLaybyPrice(65_000));
await db.exec(`select public.save_sale_plan('${revisedLayby.id}','layby',100000,'${dateSA}',2,15,20000,null);
  select public.issue_invoice('${revisedLayby.id}','proforma','${issuer()}'::jsonb)`);
await receipt(revisedLayby.id,40_000);
const originalLayby = await balanceFor(revisedLayby.id);
const laybyInvoice = await latestDocument(revisedLayby.id);
await db.exec('set role authenticated');
check('a confirmed lay-by still rejects a direct total edit',
  await refuses(db,`update public.orders set sold_total_cents=90000 where id='${revisedLayby.id}'`));
await db.exec(reviseLaybyPrice(30_000));
await db.exec(reviseLaybyPrice(30_000));
const correctedLayby = await balanceFor(revisedLayby.id);
const revisedInvoice = await latestDocument(revisedLayby.id);
check('correcting one lay-by unit preserves the other price, payments and dates',
  correctedLayby.order.status==='draft' && correctedLayby.received===40_000 && correctedLayby.balance===25_000 &&
  correctedLayby.payments[0].id===originalLayby.payments[0].id &&
  correctedLayby.order.plan_final_due===originalLayby.order.plan_final_due &&
  correctedLayby.order.plan_payment_day===originalLayby.order.plan_payment_day &&
  correctedLayby.order.plan_deposit_cents===originalLayby.order.plan_deposit_cents &&
  revisedInvoice.d.lines.map(line => line.unit_cents).join() === "30000,35000");
check('a lay-by price correction issues a new invoice and leaves the previous one unchanged',
  revisedInvoice.id!==laybyInvoice.id && revisedInvoice.d.balance_cents===25_000 &&
  (await one(db,`select document d from public.order_invoices where id='${laybyInvoice.id}'`)).d.total_cents===100_000);
check('retrying the same correction logs it only once',
  num((await one(db,`select count(*) n from public.activity_log
    where entity_id='${revisedLayby.id}' and action='price_changed'`)).n)===1);
check('a price below receipts is refused and leaves the last price and invoice intact',
  await refuses(db,reviseLaybyPrice(1_000)) &&
  (await latestDocument(revisedLayby.id)).id===revisedInvoice.id &&
  num((await one(db,`select agreed_price_cents p from public.order_lines where id='${revisedLine.id}'`)).p)===30_000);
const documentCount = async () => num((await one(db,`select count(*) n from public.order_invoices where order_id='${revisedLayby.id}'`)).n);
const beforePaidDocuments = await documentCount();
await db.exec(reviseLaybyPrice(5_000));
const closedLayby = await balanceFor(revisedLayby.id);
check('a total equal to money already received closes the lay-by without another payment or an interim invoice',
  closedLayby.order.status==='paid' && closedLayby.received===40_000 && closedLayby.balance===0 &&
  closedLayby.payments.length===1 && await documentCount()===beforePaidDocuments+1 &&
  (await latestDocument(revisedLayby.id)).d.payment.method==='bank_transfer');
check('a completed lay-by still refuses price edits',await refuses(db,reviseLaybyPrice(6_000)));
await db.exec('reset role');

console.log('\nPRICE CORRECTIONS AFTER A DEPOSIT');
check('large line prices keep exact cents even when the intermediate product exceeds 2^53',
  allocateSoldTotal(600_000_006,[500_000_015,100_000_003]).join()==='500000005,100000001');
const bundle = await newAgreement('Reserved package',50_000,'reservation');
for (const price of [20_000,14_000,10_000,6_000]) {
  const item = await make('Package unit',price,0,0);
  await db.exec(`select public.add_order_line('${bundle.id}',null,'${item.id}')`);
}
await db.exec(`select public.save_sale_plan('${bundle.id}','reservation',80003,'${dateSA}',null,null,40002,null);
  select public.issue_invoice('${bundle.id}','proforma','${issuer()}'::jsonb)`);
await receipt(bundle.id,40_002);
const packageLines = () => all(db,`select id,item_unit_id,list_price_cents,agreed_price_cents,sold_price_cents
  from public.order_lines where order_id='${bundle.id}' order by position,id`);
const originalLines = await packageLines();
const shares = allocateSoldTotal(80_003,originalLines.map(l=>num(l.list_price_cents)));
const [firstId,secondId] = originalLines.map(l=>l.id);
const correctBundle = (changes,total=80_003,received=46_002) =>
  `select public.correct_order_prices('${bundle.id}','${JSON.stringify(changes)}',${total},${received})`;
const edits = { [firstId]:{before:shares[0],cents:1_000}, [secondId]:{before:shares[1],cents:30_000} };
await receipt(bundle.id,6_000,false,'cash');
const prior = await balanceFor(bundle.id);
const priorInvoice = await latestDocument(bundle.id);
const countInvoices = async id => num((await one(db,`select count(*) n from public.order_invoices where order_id='${id}'`)).n);
const priorCount = await countInvoices(bundle.id);
await db.exec('set role anon');
check('anonymous callers cannot correct a sale',await refuses(db,correctBundle(edits)));
await db.exec('reset role');
const operator = (await one(db,'select auth.uid() id')).id;
await db.exec("set request.jwt.claim.sub='00000000-0000-0000-0000-000000000000'; set role authenticated");
check('unapproved users cannot correct a sale',await refuses(db,correctBundle(edits)));
await db.exec(`set request.jwt.claim.sub='${operator}'`);
check('a newly received payment or changed price invalidates the preview',
  await refuses(db,correctBundle(edits,80_003,40_002)) &&
  await refuses(db,correctBundle({[firstId]:{cents:50_000}})) &&
  await refuses(db,correctBundle({[firstId]:{before:40_000,cents:50_000}})));
check('an outdated draft editor cannot settle a newly confirmed reservation',
  await refuses(db,`select public.set_order_line_price('${bundle.id}','${firstId}',6000)`));
check('the entire edit fails for another order’s unit or an invalid price',
  await refuses(db,correctBundle({...edits,[revisedLine.id]:{cents:5_000}})) &&
  await refuses(db,correctBundle({[firstId]:{before:shares[0],cents:-1}})) &&
  await refuses(db,correctBundle({[firstId]:{before:shares[0],cents:12.5}})) &&
  await refuses(db,correctBundle({[firstId]:{before:shares[0],cents:10_000_000_000}})));
check('staff cannot alter a confirmed reservation directly',
  await refuses(db,`update public.orders set sold_total_cents=60000 where id='${bundle.id}'`) &&
  await refuses(db,`update public.order_lines set agreed_price_cents=60000 where id='${firstId}'`));
check('dropping below payments rolls back the entire correction and invoice',
  await refuses(db,correctBundle({[firstId]:edits[firstId]})) &&
  (await packageLines()).every(l=>l.agreed_price_cents===null) && await countInvoices(bundle.id)===priorCount);
await db.exec(correctBundle(edits));
const revised = await balanceFor(bundle.id);
const correctedInvoice = await latestDocument(bundle.id);
const finalPrices = [1_000,30_000,11_200,8_000,4_802];
check('five discounted units change in one step, keeping the other shares to the cent',
  (await packageLines()).every((l,i)=>num(l.agreed_price_cents)===finalPrices[i] && l.item_unit_id===originalLines[i].item_unit_id) &&
  revised.order.status==='draft' && revised.balance===9_000 && revised.received===46_002 &&
  revised.order.plan_deposit_cents===prior.order.plan_deposit_cents && revised.order.plan_final_due===prior.order.plan_final_due &&
  JSON.stringify(revised.payments)===JSON.stringify(prior.payments));
check('the correction issues just one new invoice and preserves the prior document',
  await countInvoices(bundle.id)===priorCount+1 && correctedInvoice.d.lines.map(l=>l.unit_cents).join()===finalPrices.join() &&
  correctedInvoice.d.balance_cents===9_000 && correctedInvoice.d.received_cents===46_002 && checkInvoiceTotals(correctedInvoice.d)===null &&
  JSON.stringify((await one(db,`select document d from public.order_invoices where id='${priorInvoice.id}'`)).d)===JSON.stringify(priorInvoice.d));
check('only edited prices are logged with the staff member and original shares',
  num((await one(db,`select count(*) n from public.activity_log where entity_id='${bundle.id}'
    and actor_id='${operator}' and action='price_changed' and (before->>'price_cents')::int in (40001,16000)`)).n)===2);
check('a stale batch cannot overwrite newer prices',await refuses(db,correctBundle(edits)));
await db.exec(correctBundle({[secondId]:{before:30_000,cents:21_000}},55_002));
const paidPackage = await balanceFor(bundle.id);
check('a correction to the amount paid closes a reservation without inventing a payment',
  paidPackage.order.status==='paid' && paidPackage.balance===0 && paidPackage.payments.length===2 &&
  (await packageLines()).map(l=>num(l.sold_price_cents)).join()==='1000,21000,11200,8000,4802' &&
  await countInvoices(bundle.id)===priorCount+2 && (await latestDocument(bundle.id)).d.balance_cents===0);
check('paid and cancelled agreements stay closed',
  await refuses(db,correctBundle({[firstId]:{before:1_000,cents:5_000}},46_002)) &&
  await refuses(db,`select public.set_order_line_price('${lay.id}',(select id from public.order_lines where order_id='${lay.id}'),100)`));
await db.exec('reset role');

const singlePrice = await newAgreement('Single discounted item',50_000,'reservation');
await db.exec(`update public.orders set delivery=true,delivery_fee_mode='manual',delivery_address='Example',delivery_fee_cents=1000
  where id='${singlePrice.id}';
  select public.save_sale_plan('${singlePrice.id}','reservation',40000,'${dateSA}',null,null,20000,null)`);
await receipt(singlePrice.id,20_000);
const setSinglePrice = (id,before,cents,total) => db.exec(`select public.correct_order_prices('${id}',
  jsonb_build_object((select id from public.order_lines where order_id='${id}'),
    jsonb_build_object('before',${before},'cents',${cents})),${total},20000)`);
await setSinglePrice(singlePrice.id,40_000,50_000,41_000);
check('restoring the asking price of a discounted single item keeps manual delivery',
  (await balanceFor(singlePrice.id)).balance===31_000);
await setSinglePrice(singlePrice.id,50_000,19_000,51_000);
check('delivery is included when checking if the new total covers the deposit',
  (await balanceFor(singlePrice.id)).order.status==='paid');
const priceFinance = await newAgreement('Financed equipment',45_000,'asset_finance');
await installation(priceFinance.id,7_000,true);
await db.exec(`select public.save_sale_plan('${priceFinance.id}','asset_finance',45000,'${dateSA}',null,null,20000,'${dateSA}')`);
await receipt(priceFinance.id,20_000);
await setSinglePrice(priceFinance.id,45_000,15_000,52_000);
check('an accepted installation stays in the corrected total and balance',
  (await balanceFor(priceFinance.id)).balance===2_000);

const agreedPair = await newAgreement('Lay-by package',20_000,'layby');
const partner = await make('Paired equipment',10_000,0,0);
await db.exec(`select public.add_order_line('${agreedPair.id}',null,'${partner.id}');
  select public.save_sale_plan('${agreedPair.id}','layby',24000,'${dateSA}',2,15,4000,null);
  select public.issue_invoice('${agreedPair.id}','proforma','${issuer()}'::jsonb)`);
await receipt(agreedPair.id,4_000);
const pairIds = await all(db,`select id from public.order_lines where order_id='${agreedPair.id}' order by position,id`);
const newSplit = { [pairIds[0].id]:{before:16_000,cents:14_000}, [pairIds[1].id]:{before:8_000,cents:10_000} };
const oldPairInvoice = await latestDocument(agreedPair.id);
await db.exec(`select public.correct_order_prices('${agreedPair.id}','${JSON.stringify(newSplit)}',24000,4000)`);
const newPairInvoice = await latestDocument(agreedPair.id);
check('a discounted lay-by can redistribute prices without changing the total, instalments or receipt',
  newPairInvoice.id!==oldPairInvoice.id && newPairInvoice.d.lines.map(l=>l.unit_cents).join()==='14000,10000' &&
  newPairInvoice.d.balance_cents===20_000 && (await balanceFor(agreedPair.id)).monthly===10_000);
await db.exec(`select public.void_order('${agreedPair.id}','Test cancellation')`);
check('the batch editor rejects a cancelled agreement',
  await refuses(db,`select public.correct_order_prices('${agreedPair.id}',
    '${JSON.stringify({ [pairIds[0].id]:{before:14_000,cents:15_000} })}',24000,4000)`));

console.log('\nADDING STOCK AFTER A DEPOSIT');
const extended = await newAgreement('Bundle with a later purchase',50_000,'reservation');
const originalExtra = await make('Original bundle item',25_000,0,0);
const appendStock = await make('Extra shelving units',18_000,0,0);
await db.exec(`update public.items set stock_quantity=3 where id='${appendStock.id}';
  select public.add_order_line('${extended.id}',null,'${originalExtra.id}');
  update public.orders set delivery=true,delivery_fee_mode='manual',delivery_address='Example',delivery_fee_cents=5000
    where id='${extended.id}';
  select public.save_sale_plan('${extended.id}','reservation',60001,'${dateSA}',null,null,30001,null);
  select public.issue_invoice('${extended.id}','proforma','${issuer()}'::jsonb)`);
await receipt(extended.id,30_001);
await receipt(extended.id,123,false,'cash');
const beforeAppend = await balanceFor(extended.id);
const invoiceBeforeAppend = await latestDocument(extended.id);
const invoicesBeforeAppend = await countInvoices(extended.id);
const appendUnits = ({ id=extended.id, quantity=2, price=12_501, total=65_001,
  paid=30_124, count=2, code=null, item=appendStock.id }={}) =>
  `select public.append_order_units('${id}',${quantity},${price},${total},${paid},${count},
    ${code ? `'${code}'` : 'null'},${item ? `'${item}'` : 'null'}) result`;
await db.exec('set role anon');
check('an anonymous caller cannot append to a sale',await refuses(db,appendUnits()));
await db.exec("reset role; set request.jwt.claim.sub='00000000-0000-0000-0000-000000000000'; set role authenticated");
check('an unapproved account cannot append to a sale',await refuses(db,appendUnits()));
await db.exec(`set request.jwt.claim.sub='${operator}'`);
check('a confirmed order still rejects the old draft addition endpoint',
  await refuses(db,`select public.add_order_line('${extended.id}',null,'${appendStock.id}')`));
check('invalid, stale and unavailable additions have no effects',
  await refuses(db,appendUnits({price:-1})) && await refuses(db,appendUnits({price:null})) &&
  await refuses(db,appendUnits({paid:30_001})) && await refuses(db,appendUnits({total:60_001})) &&
  await refuses(db,appendUnits({quantity:4})) && await countInvoices(extended.id)===invoicesBeforeAppend &&
  num((await one(db,`select available_quantity n from public.items where id='${appendStock.id}'`)).n)===3);
const { result: appended } = await one(db,appendUnits());
const afterAppend = await balanceFor(extended.id);
const invoiceAfterAppend = await latestDocument(extended.id);
const extendedLines = async () => all(db,`select id,item_unit_id,agreed_price_cents,sold_price_cents
  from public.order_lines where order_id='${extended.id}' order by position,id`);
check('adding two available units preserves the negotiated shares and includes delivery once',
  appended.units.join()===`${appendStock.sku}.1,${appendStock.sku}.2` &&
  (await extendedLines()).map(line=>num(line.agreed_price_cents)).join()==='40000,20001,12501,12501' &&
  afterAppend.balance===59_879 && afterAppend.order.delivery_fee_cents===5_000 &&
  afterAppend.order.plan_deposit_cents===beforeAppend.order.plan_deposit_cents &&
  afterAppend.order.plan_final_due===beforeAppend.order.plan_final_due &&
  JSON.stringify(afterAppend.payments)===JSON.stringify(beforeAppend.payments));
check('appending issues just one revised invoice and keeps the original document',
  await countInvoices(extended.id)===invoicesBeforeAppend+1 && invoiceAfterAppend.d.lines.length===4 &&
  invoiceAfterAppend.d.total_cents===90_003 && invoiceAfterAppend.d.balance_cents===59_879 &&
  checkInvoiceTotals(invoiceAfterAppend.d)===null &&
  JSON.stringify((await one(db,`select document d from public.order_invoices where id='${invoiceBeforeAppend.id}'`)).d)
    ===JSON.stringify(invoiceBeforeAppend.d));
check('the rest of a partly held listing stays available and the addition is audited once',
  num((await one(db,`select available_quantity n from public.public_items where id='${appendStock.id}'`)).n)===1 &&
  num((await one(db,`select count(*) n from public.activity_log where entity_id='${extended.id}' and actor_id='${operator}'
    and action='updated' and jsonb_array_length(after->'units')=2`)).n)===1);
check('a duplicate submission is refused even while a unit remains available',await refuses(db,appendUnits()));
const lastUnit = { quantity:1,price:0,total:90_003,count:4,item:null,code:`${appendStock.sku}.3` };
await db.exec(appendUnits(lastUnit));
check('a deliberately free unit reserves exactly that unit and a retry cannot add another',
  (await extendedLines()).length===5 && (await balanceFor(extended.id)).balance===59_879 &&
  await refuses(db,appendUnits(lastUnit)) &&
  (await one(db,`select availability from public.public_items where id='${appendStock.id}'`)).availability==='reserved');
await db.exec('reset role');
await receipt(extended.id,59_879);
check('the final payment settles all units at the agreed prices and closes additions',
  (await balanceFor(extended.id)).order.status==='paid' &&
  (await extendedLines()).map(line=>num(line.sold_price_cents)).join()==='40000,20001,12501,12501,0' &&
  await refuses(db,appendUnits({quantity:1,total:90_003,paid:90_003,count:5})));

const financeExtra = await make('Added installation accessory',5_000,0,0);
check('cancelled agreements cannot add stock',
  await refuses(db,appendUnits({id:agreedPair.id,item:financeExtra.id,quantity:1,total:24_000,paid:4_000})));
await db.exec(appendUnits({id:priceFinance.id,item:financeExtra.id,quantity:1,price:5_000,total:22_000,paid:20_000,count:1}));
check('Rental Finance preserves the accepted installation and holds the new stock off the storefront',
  (await balanceFor(priceFinance.id)).balance===7_000 &&
  !(await one(db,`select id from public.public_items where id='${financeExtra.id}'`)));
await db.exec(`select public.void_order('${priceFinance.id}','Test cancellation')`);
check('cancelling the enlarged agreement releases the extra unit and keeps its receipt',
  (await one(db,`select availability from public.public_items where id='${financeExtra.id}'`)).availability==='available' &&
  (await balanceFor(priceFinance.id)).received===20_000);

console.log('\nRELEASING A UNIT FROM AN OPEN SALE');
const releaseBatch = await make('Batch of release test units',30_000,0,0);
const releaseTail = await make('Remaining item with rounding cents',10_000,0,0);
const releaseOrder = await one(db,`insert into public.orders(lead_id) values('${testBuyer.id}') returning id`);
const otherHold = await one(db,`insert into public.orders(lead_id) values('${testBuyer.id}') returning id`);
await db.exec(`update public.items set stock_quantity=3 where id='${releaseBatch.id}';
  select public.add_order_line('${releaseOrder.id}',null,'${releaseBatch.id}',2);
  select public.add_order_line('${releaseOrder.id}',null,'${releaseTail.id}');
  select public.add_order_line('${otherHold.id}',null,'${releaseBatch.id}');
  select public.choose_purchase_option('${releaseOrder.id}','layby');
  update public.orders set delivery=true,delivery_fee_mode='manual',delivery_address='Example',delivery_fee_cents=5000
    where id='${releaseOrder.id}';
  select public.save_sale_plan('${releaseOrder.id}','layby',60001,'${dateSA}',2,15,8000,null);
  select public.issue_invoice('${releaseOrder.id}','proforma','${issuer()}'::jsonb)`);
await receipt(releaseOrder.id,20_000);
const releaseLines = () => all(db,`select id,item_unit_id,unit_code,agreed_price_cents,sold_price_cents
  from public.order_lines where order_id='${releaseOrder.id}' order by position,id`);
const [keptUnit, releasedUnit, tailUnit] = await releaseLines();
const siblingHold = await one(db,`select id from public.order_lines where order_id='${otherHold.id}'`);
const releaseBefore = await balanceFor(releaseOrder.id);
const releaseInvoiceBefore = await latestDocument(releaseOrder.id);
const releaseInvoiceCount = await countInvoices(releaseOrder.id);
const releaseUnit = ({ order=releaseOrder.id, line=releasedUnit.id, total=65_001,
  paid=20_000, price=25_714, count=3 }={}) =>
  `select public.release_sale_unit('${order}','${line}',${total},${paid},${price},${count}) as result`;
await db.exec('set role anon');
check('anonymous users cannot release sale units',await refuses(db,releaseUnit()));
await db.exec("reset role; set request.jwt.claim.sub='00000000-0000-0000-0000-000000000000'; set role authenticated");
check('unapproved accounts cannot release sale units',await refuses(db,releaseUnit()));
await db.exec(`set request.jwt.claim.sub='${operator}'`);
check('direct deletes, stale previews and another order’s unit are refused',
  await refuses(db,`delete from public.order_lines where id='${releasedUnit.id}'`) &&
  await refuses(db,releaseUnit({total:65_000})) && await refuses(db,releaseUnit({paid:19_999})) &&
  await refuses(db,releaseUnit({price:25_715})) && await refuses(db,releaseUnit({count:2})) &&
  await refuses(db,releaseUnit({line:siblingHold.id})) && await countInvoices(releaseOrder.id)===releaseInvoiceCount);
const { result: released } = await one(db,releaseUnit());
const releaseAfter = await balanceFor(releaseOrder.id);
check('release subtracts the original bundle share and keeps delivery, due dates and receipts',
  released.unit_code===releasedUnit.unit_code && releaseAfter.order.status==='draft' &&
  releaseAfter.order.charged_total_cents===39_287 && releaseAfter.balance===19_287 &&
  releaseAfter.order.plan_final_due===releaseBefore.order.plan_final_due &&
  releaseAfter.order.plan_deposit_cents===releaseBefore.order.plan_deposit_cents &&
  JSON.stringify(releaseAfter.payments)===JSON.stringify(releaseBefore.payments) &&
  (await releaseLines()).map(line=>line.agreed_price_cents).join()==='25714,8573');
const releasedBatchUnits = await all(db,`select current_order_line_id,status from public.item_units
  where item_id='${releaseBatch.id}' order by unit_number`);
check('only the selected physical unit returns to stock, with other holds intact',
  releasedBatchUnits[0].current_order_line_id===keptUnit.id && releasedBatchUnits[1].current_order_line_id===null &&
  releasedBatchUnits[1].status==='listed' && releasedBatchUnits[2].current_order_line_id===siblingHold.id &&
  (await one(db,`select available_quantity from public.items where id='${releaseBatch.id}'`)).available_quantity===1);
const releaseInvoiceAfter = await latestDocument(releaseOrder.id);
check('release creates one invoice revision with the new balance and keeps the original',
  await countInvoices(releaseOrder.id)===releaseInvoiceCount+1 && releaseInvoiceAfter.d.total_cents===39_287 &&
  releaseInvoiceAfter.d.balance_cents===19_287 && releaseInvoiceAfter.d.lines.length===2 &&
  checkInvoiceTotals(releaseInvoiceAfter.d)===null &&
  JSON.stringify((await one(db,`select document d from public.order_invoices where id='${releaseInvoiceBefore.id}'`)).d)
    ===JSON.stringify(releaseInvoiceBefore.d));
check('retry and a release below the amount paid leave stock, receipts and documents intact',
  await refuses(db,releaseUnit()) && await refuses(db,releaseUnit({line:keptUnit.id,total:39_287,count:2})) &&
  (await releaseLines()).length===2 && (await balanceFor(releaseOrder.id)).payments.length===1 &&
  await countInvoices(releaseOrder.id)===releaseInvoiceCount+1);
await receipt(releaseOrder.id,10_714);
const beforeReleaseAndClose = await countInvoices(releaseOrder.id);
await db.exec(releaseUnit({line:tailUnit.id,total:39_287,paid:30_714,price:8_573,count:2}));
const releaseClosed = await balanceFor(releaseOrder.id);
check('releasing to a zero balance marks the remaining unit sold without another receipt',
  releaseClosed.order.status==='paid' && releaseClosed.balance===0 && releaseClosed.payments.length===2 &&
  (await releaseLines())[0].sold_price_cents===25_714 && await countInvoices(releaseOrder.id)===beforeReleaseAndClose+1 &&
  await refuses(db,releaseUnit({line:keptUnit.id,total:30_714,paid:30_714,count:1})));
await db.exec('reset role');

const lastDraft = await newAgreement('Draft sale release above asking',10_000,'immediate');
const lastDraftLine = await one(db,`select id from public.order_lines where order_id='${lastDraft.id}'`);
await db.exec(`update public.orders set sold_total_cents=11000 where id='${lastDraft.id}'`);
await db.exec(releaseUnit({order:lastDraft.id,line:lastDraftLine.id,total:11_000,paid:0,price:11_000,count:1}));
check('releasing the last unit on a draft clears its negotiated goods total',
  (await balanceFor(lastDraft.id)).order.sold_total_cents===null);

const rental=await newAgreement('18-day hire example',20_000,'hire');
check('a hire cannot use the sale agreement action to add stock',
  await refuses(db,appendUnits({id:rental.id,item:financeExtra.id,quantity:1,total:20_000,paid:0,count:1})));
await db.exec(`update public.orders set hire_start='2026-09-01',hire_end='2026-09-18' where id='${rental.id}'`);
await db.exec(`select public.issue_invoice('${rental.id}','proforma','${issuer()}'::jsonb)`);
currentDoc=await latestDocument(rental.id);
check('18-day hire is 7 x R8.00 + 11 x R6.80 = R130.80',currentDoc.d.subtotal_cents===13_080 && currentDoc.d.lines[0].description.includes('7 x R8.00 + 11 x R6.80'));
check('hire invoice and payment ledger match the unchanged hire calculation',currentDoc.d.total_cents===13_080 && checkInvoiceTotals(currentDoc.d)===null);
await db.exec(`select public.confirm_hire_paid('${rental.id}','card_machine','Hire test')`);
check('a paid hire is visible as Coming back soon',(await one(db,`select availability from public.public_items where id='${rental.item.id}'`)).availability==='on_hire');
await db.exec(`select public.return_hire('${rental.id}')`);
check('returning the hire makes the item available again without losing its payment history',(await one(db,`select availability from public.public_items where id='${rental.item.id}'`)).availability==='available' && (await balanceFor(rental.id)).received===13_080);

const financed=await newAgreement('Installation example',100_000,'asset_finance');
await installation(financed.id,20_000);
await db.exec(`select public.save_sale_plan('${financed.id}','asset_finance',100000,'${dateSA}',null,null,20000,'${dateSA}'); select public.issue_invoice('${financed.id}','proforma','${issuer()}'::jsonb)`);
check('an optional installation quote is not charged until accepted',(await latestDocument(financed.id)).d.total_cents===100_000);
await receipt(financed.id,20_000);
await installation(financed.id,20_000,true);
currentDoc=await latestDocument(financed.id);
check('accepted installation updates total, outstanding balance and invoice after payment',currentDoc.d.total_cents===120_000 && currentDoc.d.balance_cents===100_000 && currentDoc.d.charges.installation_cents===20_000 && checkInvoiceTotals(currentDoc.d)===null);
check('Rental Finance stock is hidden',num((await one(db,`select count(*) n from public.public_items where id='${financed.item.id}'`)).n)===0);
check('installation quotes cannot be attached to other purchase options',await refuses(db,`select public.set_order_installation('${reservation.id}',100,true)`));
check('accepted installation requires a non-negative quote',await refuses(db,`select public.set_order_installation('${financed.id}',null,true)`));
await receipt(financed.id,100_000);
await installation(financed.id,30_000,true);
settled=await balanceFor(financed.id);
check('installation added after full payment preserves recorded payments and reopens only the extra balance',settled.order.status==='paid' && settled.received===120_000 && settled.balance===10_000);
await receipt(financed.id,10_000);
await installation(financed.id,20_000,true);
settled=await balanceFor(financed.id);
check('a lower accepted installation quote preserves receipts and shows the refund due',settled.balance===0 && settled.refundDue===10_000);
await receipt(financed.id,10_000,true,'cash');
currentDoc=await latestDocument(financed.id);
check('Cash refunds reconcile the invoice without cancelling the completed sale',currentDoc.d.received_cents===120_000 && currentDoc.d.refund_due_cents===0 && currentDoc.d.payments.at(-1).method==='cash' && checkInvoiceTotals(currentDoc.d)===null);
await db.exec(`select public.void_order('${financed.id}','Test cancellation')`);
// Paid stock is republished by the server action through the normal publish gate.
await db.exec(`update public.items set published_at=now() where id='${financed.item.id}' and status='listed'`);
check('cancelling Rental Finance makes the item available again',(await one(db,`select availability from public.public_items where id='${financed.item.id}'`)).availability==='available');

const tag=(await one(db,'select id from public.tags limit 1')).id;
await db.exec(`set role authenticated; insert into public.item_tags(item_id,tag_id) values('${financed.item.id}','${tag}'); delete from public.item_tags where item_id='${financed.item.id}' and tag_id='${tag}'`);
check('approved staff can remove the last product tag',num((await one(db,`select count(*) n from public.item_tags where item_id='${financed.item.id}'`)).n)===0);
check('new charge columns cannot be written outside the validating RPC',!(await one(db,"select has_column_privilege('authenticated','public.orders','installation_quote_cents','update') allowed")).allowed);
await db.exec('reset role');

console.log('\nPHYSICAL UNITS AND MULTI-QUANTITY ORDERS');
const batch = await make('Seven mattresses',100_000,350_003,0);
await db.exec(`update public.items set stock_quantity=7 where id='${batch.id}'`);
const orderForUnits = async () => one(db,`insert into public.orders(lead_id) values('${testBuyer.id}') returning id,code`);
const unitOrder = await orderForUnits();
const otherUnits = await orderForUnits();
const batchState = async () => one(db,`select status,stock_quantity,available_quantity,website_availability from public.items where id='${batch.id}'`);
const batchLines = async id => all(db,`select id,item_unit_id,unit_code,list_price_cents,sold_price_cents from public.order_lines where order_id='${id}' order by position,id`);
const freeCodes = async () => (await all(db,`select code from public.item_units where item_id='${batch.id}' and current_order_line_id is null and retired_at is null and status='listed' order by unit_number`)).map(u=>u.code);
r=await batchState();
check('a count of seven creates seven numbered physical units and seven available',r.stock_quantity===7 && r.available_quantity===7 && (await freeCodes()).length===7);
await db.exec(`select public.add_order_line('${unitOrder.id}',null,'${batch.id}',2)`);
let assigned=await batchLines(unitOrder.id);
check('quantity two holds the first two distinct physical units',assigned.map(l=>l.unit_code).join()===`${batch.sku}.1,${batch.sku}.2`);
check('the price snapshots count both units',assigned.reduce((s,l)=>s+num(l.list_price_cents),0)===200_000);
r=await batchState();
check('two held out of seven leaves five available on one public listing',r.available_quantity===5 && r.status==='listed' && r.website_availability==='available' && num((await one(db,`select count(*) n from public.public_items where id='${batch.id}'`)).n)===1);
await db.exec('set role anon');
r=await one(db,`select available_quantity from public.public_items where id='${batch.id}'`);
check('the anonymous storefront sees the real remaining quantity',r.available_quantity===5);
check('anonymous readers cannot see physical identities or customer holds',await refuses(db,'select * from public.item_units'));
await db.exec('reset role');
await db.exec(`select public.add_order_line('${otherUnits.id}',null,'${batch.id}',3)`);
let otherAssigned=await batchLines(otherUnits.id);
check('another order gets different physical units from the same listing',otherAssigned.map(l=>l.unit_code).join()===`${batch.sku}.3,${batch.sku}.4,${batch.sku}.5`);
check('an oversized request fails atomically with no extra holds',await refuses(db,`select public.add_order_line('${otherUnits.id}',null,'${batch.id}',3)`) && (await batchLines(otherUnits.id)).length===3 && (await batchState()).available_quantity===2);
check('zero, negative and null quantities cannot allocate stock',await refuses(db,`select public.add_order_line('${otherUnits.id}',null,'${batch.id}',0)`) && await refuses(db,`select public.add_order_line('${otherUnits.id}',null,'${batch.id}',-1)`) && await refuses(db,`select public.add_order_line('${otherUnits.id}',null,'${batch.id}',null)`));
await db.exec(`select public.choose_purchase_option('${unitOrder.id}','layby'); select public.save_sale_plan('${unitOrder.id}','layby',200000,'${dateSA}',2,15,20000,null)`);
check('confirmed lay-by fixes its exact physical units',await refuses(db,`select public.add_order_line('${unitOrder.id}',null,'${batch.id}',1)`) && await refuses(db,`select public.remove_order_line('${unitOrder.id}','${batch.id}','${assigned[0].id}')`));
await db.exec(`select public.issue_invoice('${unitOrder.id}','proforma','${issuer()}'::jsonb)`);
let unitDoc=await latestDocument(unitOrder.id);
check('the proforma prints both assigned unit codes and their combined price',unitDoc.d.lines.map(l=>l.code).join()===`${batch.sku}.1,${batch.sku}.2` && unitDoc.d.total_cents===200_000 && checkInvoiceTotals(unitDoc.d)===null);
await receipt(unitOrder.id,20_000);
check('the lay-by deposit reduces the combined balance, without selling free stock',(await balanceFor(unitOrder.id)).balance===180_000 && (await batchState()).available_quantity===2);
const unitCost=await one(db,`select sum(cost_total_cents) total from public.order_line_economics where order_id='${unitOrder.id}'`);
check('the order carries only its units share of the existing listing cost',num(unitCost.total)===100_000);
await receipt(unitOrder.id,180_000);
r=await one(db,`select status,sold_total_cents from public.orders where id='${unitOrder.id}'`);
check('full payment sells both assigned units for the combined total',r.status==='paid' && num(r.sold_total_cents)===200_000 && (await batchLines(unitOrder.id)).every(l=>num(l.sold_price_cents)===100_000));
r=await one(db,`select count(*) filter(where is_sold) sold,sum(revenue_cents) revenue,sum(cost_cents) cost from public.item_analytics where item_id='${batch.id}'`);
check('partial listing sales report two units and actual revenue while preserving total costs',num(r.sold)===2 && num(r.revenue)===200_000 && num(r.cost)===350_003 && (await batchState()).status==='listed');
check('held and sold physical units cannot be removed by lowering the count',await refuses(db,`update public.items set stock_quantity=0 where id='${batch.id}'`));
await db.exec(`select public.void_order('${unitOrder.id}','Unit test cancellation')`);
check('cancelling releases those same two unit identities without touching another order',(await freeCodes()).join()===`${batch.sku}.1,${batch.sku}.2,${batch.sku}.6,${batch.sku}.7` && (await batchState()).available_quantity===4 && (await batchLines(otherUnits.id)).length===3);
check('cancelled orders retain their assigned numbers and immutable payment history',(await batchLines(unitOrder.id)).map(l=>l.unit_code).join()===assigned.map(l=>l.unit_code).join() && (await balanceFor(unitOrder.id)).received===200_000);

const reclaim = await orderForUnits();
await db.exec(`select public.add_order_line('${reclaim.id}',null,'${batch.id}',2)`);
check('released units can be reserved again under the same numbers',(await batchLines(reclaim.id)).map(l=>l.unit_code).join()===`${batch.sku}.1,${batch.sku}.2`);
const singleRemoved=(await batchLines(reclaim.id))[0];
await db.exec(`select public.remove_order_line('${reclaim.id}','${batch.id}','${singleRemoved.id}')`);
check('removing one line releases only that unit',(await batchLines(reclaim.id)).length===1 && (await freeCodes()).includes(`${batch.sku}.1`) && !(await freeCodes()).includes(`${batch.sku}.2`));
await db.exec(`select public.add_order_line('${reclaim.id}',null,'${batch.id}',1); select public.remove_order_line('${reclaim.id}','${batch.id}')`);
check('an older caller without a line id still removes only one physical unit',(await batchLines(reclaim.id)).length===1);
await db.exec(`delete from public.orders where id='${reclaim.id}'`);
check('discarding a draft releases its units in the same database transaction',(await freeCodes()).includes(`${batch.sku}.2`) && (await batchState()).available_quantity===4);

const allFree=await orderForUnits();
await db.exec(`select public.add_order_line('${allFree.id}',null,'${batch.id}',4); select public.choose_purchase_option('${allFree.id}','layby'); select public.choose_purchase_option('${otherUnits.id}','layby')`);
check('the listing is hidden only after all seven physical units are held on lay-by',(await batchState()).available_quantity===0 && (await batchState()).website_availability==='hidden');
await db.exec('set role anon');
check('zero-stock lay-by listings are denied through the public base API',num((await one(db,`select count(*) n from public.items where id='${batch.id}'`)).n)===0);
await db.exec('reset role');
await db.exec(`select public.void_order('${allFree.id}','Release test stock'); select public.void_order('${otherUnits.id}','Release test stock')`);
check('cancellation restores all seven original unit numbers to the public listing',(await freeCodes()).length===7 && (await batchState()).website_availability==='available');

// The installation quote belongs to the order, while product prices belong to
// its physical units. Keep payment history and free stock independent of it.
const financeUnits=await orderForUnits();
await db.exec(`select public.add_order_line('${financeUnits.id}',null,'${batch.id}',2); select public.choose_purchase_option('${financeUnits.id}','asset_finance'); select public.save_sale_plan('${financeUnits.id}','asset_finance',200000,'${dateSA}',null,null,20000,'${dateSA}'); select public.issue_invoice('${financeUnits.id}','proforma','${issuer()}'::jsonb)`);
const financeAssigned=await batchLines(financeUnits.id);
const financeBeforeDeposit=await latestDocument(financeUnits.id);
await receipt(financeUnits.id,20_000);
await installation(financeUnits.id,15_000,true);
let financeUnitDoc=await latestDocument(financeUnits.id);
check('a finance installation is charged once per order alongside both physical units',financeUnitDoc.d.lines.length===2 && financeUnitDoc.d.total_cents===215_000 && financeUnitDoc.d.charges.installation_cents===15_000 && financeUnitDoc.d.balance_cents===195_000 && checkInvoiceTotals(financeUnitDoc.d)===null);
check('a partial finance hold leaves five free units available on the public listing',(await batchState()).available_quantity===5 && (await batchState()).website_availability==='available');
check('finance amount updates preserve the previously issued unit proforma',(await one(db,`select document d from public.order_invoices where id='${financeBeforeDeposit.id}'`)).d.total_cents===200_000);
await receipt(financeUnits.id,195_000);
check('full finance payment sells only its two assigned units',(await batchLines(financeUnits.id)).every(l=>num(l.sold_price_cents)===100_000) && (await batchState()).available_quantity===5);
await installation(financeUnits.id,25_000,true);
check('extra installation after a multi-unit payment reopens only the extra balance',(await balanceFor(financeUnits.id)).balance===10_000 && (await balanceFor(financeUnits.id)).received===215_000);
await receipt(financeUnits.id,10_000);
await installation(financeUnits.id,15_000,true);
await receipt(financeUnits.id,10_000,true,'cash');
financeUnitDoc=await latestDocument(financeUnits.id);
check('multi-unit finance payments and a Cash refund reconcile the current invoice',financeUnitDoc.d.balance_cents===0 && financeUnitDoc.d.received_cents===215_000 && financeUnitDoc.d.refund_due_cents===0 && checkInvoiceTotals(financeUnitDoc.d)===null);
await db.exec(`select public.void_order('${financeUnits.id}','Release financed test units')`);
const financeReleasedCodes=await freeCodes();
check('finance cancellation restores its same unit numbers without erasing receipts',financeReleasedCodes.length===7 && financeAssigned.every(line=>financeReleasedCodes.includes(line.unit_code)) && (await batchLines(financeUnits.id)).map(l=>l.unit_code).join()===financeAssigned.map(l=>l.unit_code).join() && (await balanceFor(financeUnits.id)).received===215_000);

const stockHire = await orderForUnits();
await db.exec(`select public.add_order_line('${stockHire.id}',null,'${batch.id}',2); select public.choose_purchase_option('${stockHire.id}','hire'); update public.orders set hire_start='2026-09-01',hire_end='2026-09-02' where id='${stockHire.id}'; select public.confirm_hire_paid('${stockHire.id}','card_machine','Two units hired')`);
check('hire pricing counts both units and leaves the remaining five available',num((await one(db,`select sold_total_cents from public.orders where id='${stockHire.id}'`)).sold_total_cents)===16_000 && (await batchState()).available_quantity===5);
await db.exec(`select public.return_hire('${stockHire.id}')`);
const nextHire=await orderForUnits();
await db.exec(`select public.add_order_line('${nextHire.id}',null,'${batch.id}',2)`);
await db.exec(`select public.void_order('${stockHire.id}','Correct old returned hire record')`);
check('cancelling a returned hire never releases units now held by another order',(await batchState()).available_quantity===5 && (await all(db,`select u.id from public.item_units u join public.order_lines l on l.id=u.current_order_line_id where l.order_id='${nextHire.id}'`)).length===2);
await db.exec(`select public.void_order('${nextHire.id}','Release test stock')`);
await db.exec(`update public.items set stock_quantity=5 where id='${batch.id}'; update public.items set stock_quantity=7 where id='${batch.id}'`);
check('stock reductions retire free identities and later additions never reuse labels',(await freeCodes()).join()===`${batch.sku}.1,${batch.sku}.2,${batch.sku}.3,${batch.sku}.4,${batch.sku}.5,${batch.sku}.8,${batch.sku}.9`);
const codeOrder=await orderForUnits();
await db.exec(`select public.add_order_line('${codeOrder.id}','${batch.sku}.9')`);
check('a physical sticker can select that exact available unit',(await batchLines(codeOrder.id))[0].unit_code===`${batch.sku}.9`);
check('a second order cannot allocate an already held physical unit',await refuses(db,`select public.add_order_line('${otherUnits.id}','${batch.sku}.9')`));
await db.exec(`select public.void_order('${codeOrder.id}','Release test stock')`);

await db.exec('set role authenticated');
check('staff cannot overwrite the derived available quantity',await refuses(db,`update public.items set available_quantity=999 where id='${batch.id}'`));
check('staff cannot forge unit statuses or assignments',await refuses(db,`update public.item_units set current_order_line_id=null,status='listed' where item_id='${batch.id}'`));
check('staff cannot bypass stock allocation by inserting order lines',!(await one(db,"select has_table_privilege('authenticated','public.order_lines','insert') allowed")).allowed);
const staffQuantityOrder=await one(db,`insert into public.orders(lead_id) values('${testBuyer.id}') returning id`);
await db.exec(`select public.add_order_line('${staffQuantityOrder.id}',null,'${batch.id}',2)`);
check('approved staff can allocate a quantity through the validating RPC',(await batchLines(staffQuantityOrder.id)).length===2);
await db.exec(`select public.void_order('${staffQuantityOrder.id}','Staff cancellation')`);
await db.exec('reset role');


console.log('\nUPGRADING EXISTING PAYMENT HISTORY');
let historicalVoid, historicalHire;
const upgraded = await build({ before: '20261012154553_order_charges_payments_and_availability.sql', seed: async oldDb => {
  await signIn(oldDb);
  const cat=(await one(oldDb,"select id from public.categories limit 1")).id;
  const buyer=(await one(oldDb,"insert into public.leads(full_name,email,source) values('Historical Test','historical@example.test','walk_in') returning id")).id;
  const olderItem=async name => {
    const i=await one(oldDb,`insert into public.items(title,category_id,condition_grade,list_price_cents,description,status)
      values('${name}','${cat}','B',20000,'A complete test item for verifying the migration of existing records.','listed') returning id`);
    await oldDb.exec(`insert into public.item_media(item_id,kind,storage_path,is_placeholder) values('${i.id}','photo','${i.id}/test.jpg',false); update public.items set published_at=now() where id='${i.id}'`);
    return i.id;
  };
  const soldItem=await olderItem('Historical sold item');
  historicalVoid=(await one(oldDb,`insert into public.orders(lead_id) values('${buyer}') returning id`)).id;
  await oldDb.exec(`select public.add_order_line('${historicalVoid}',null,'${soldItem}'); select public.choose_purchase_option('${historicalVoid}','immediate');
    select public.confirm_order_paid('${historicalVoid}',20000,'card_machine','Historical slip'); select public.void_order('${historicalVoid}','Test cancellation')`);
  const hiredItem=await olderItem('Historical hired item');
  historicalHire={ id:(await one(oldDb,`insert into public.orders(lead_id) values('${buyer}') returning id`)).id,item:hiredItem };
  await oldDb.exec(`select public.add_order_line('${historicalHire.id}',null,'${hiredItem}'); select public.choose_purchase_option('${historicalHire.id}','hire');
    update public.orders set hire_start='2026-09-01',hire_end='2026-09-18' where id='${historicalHire.id}'; select public.confirm_hire_paid('${historicalHire.id}','bank_transfer','Historical hire')`);
} });
r=await one(upgraded,`select amount_cents,reference,entry_kind from public.order_receipts where order_id='${historicalVoid}'`);
check('a previously cancelled paid order retains its recorded full payment for refund reconciliation',num(r.amount_cents)===20_000 && r.entry_kind==='payment' && r.reference==='Historical slip');
r=await one(upgraded,`select amount_cents from public.order_receipts where order_id='${historicalHire.id}'`);
check('an existing paid hire is converted to the payment ledger exactly once',num(r.amount_cents)===13_080 && num((await one(upgraded,`select count(*) n from public.order_receipts where order_id='${historicalHire.id}'`)).n)===1);
check('an existing complete hire is republished as Coming back soon',(await one(upgraded,`select availability from public.public_items where id='${historicalHire.item}'`)).availability==='on_hire');
check('retired workshop reports are not publicly readable',!(await one(upgraded,"select has_column_privilege('anon','public.items','workshop_notes','select') allowed")).allowed);
await upgraded.close();

console.log('\nUPGRADING EXISTING PHYSICAL STOCK');
let legacyUnits;
const unitUpgrade = await build({before:'20261014131244_unit_inventory_and_quantity_orders.sql',seed:async oldDb=>{
  await signIn(oldDb);
  const cat=(await one(oldDb,'select id from public.categories limit 1')).id;
  const buyer=(await one(oldDb,"insert into public.leads(full_name,email,source) values('Legacy unit test','legacy-units@example.test','walk_in') returning id")).id;
  const oldItem=async(name,quantity)=>{
    const i=await one(oldDb,`insert into public.items(title,category_id,condition_grade,list_price_cents,stock_quantity,description,status) values('${name}','${cat}','B',100000,${quantity},'A complete fixture for checking preservation of pre-existing unit records.','listed') returning id,sku`);
    await oldDb.exec(`insert into public.item_media(item_id,kind,storage_path,is_placeholder) values('${i.id}','photo','${i.id}/test.jpg',false); update public.items set published_at=now() where id='${i.id}'`);
    return i;
  };
  const stock=await oldItem('Existing seven-unit listing',7);
  const oldOrder=(await one(oldDb,`insert into public.orders(lead_id) values('${buyer}') returning id`)).id;
  await oldDb.exec(`select public.add_order_line('${oldOrder}',null,'${stock.id}'); select public.choose_purchase_option('${oldOrder}','layby'); select public.save_sale_plan('${oldOrder}','layby',100000,'2026-01-01',2,15,10000,null); select public.issue_invoice('${oldOrder}','proforma','${issuer()}'::jsonb); select public.record_order_receipt('${oldOrder}',10000,'bank_transfer','Legacy deposit','2026-01-01',gen_random_uuid(),false)`);
  const document=await one(oldDb,`select id,document from public.order_invoices where order_id='${oldOrder}' order by issued_at desc,number desc limit 1`);
  const bench=await oldItem('Existing hold moved to workshop',1);
  const benchOrder=(await one(oldDb,`insert into public.orders(lead_id) values('${buyer}') returning id`)).id;
  await oldDb.exec(`select public.add_order_line('${benchOrder}',null,'${bench.id}'); update public.items set status='refurbishing' where id='${bench.id}'`);
  const relisted=await oldItem('Existing draft manually relisted',7);
  const relistedOrder=(await one(oldDb,`insert into public.orders(lead_id) values('${buyer}') returning id`)).id;
  await oldDb.exec(`select public.add_order_line('${relistedOrder}',null,'${relisted.id}'); update public.items set status='listed' where id='${relisted.id}'`);
  const empty=await oldItem('Existing empty listing',0);
  legacyUnits={stock,oldOrder,document,bench,benchOrder,relisted,relistedOrder,empty};
}});
r=await one(unitUpgrade,`select status,available_quantity from public.items where id='${legacyUnits.stock.id}'`);
check('an existing single hold on a seven-unit listing leaves six real units available after upgrade',r.status==='listed' && r.available_quantity===6);
r=await one(unitUpgrade,`select unit_code from public.order_lines where order_id='${legacyUnits.oldOrder}'`);
check('the existing order receives a stable physical identity',r.unit_code===`${legacyUnits.stock.sku}.1`);
r=await one(unitUpgrade,`select sold_total_cents,charged_total_cents from public.orders where id='${legacyUnits.oldOrder}'`);
check('upgrading unit identities does not rewrite the historical agreement total',num(r.sold_total_cents)===100_000 && num(r.charged_total_cents)===100_000);
r=await one(unitUpgrade,`select document from public.order_invoices where id='${legacyUnits.document.id}'`);
check('an already issued legacy invoice remains byte-for-byte equivalent',JSON.stringify(r.document)===JSON.stringify(legacyUnits.document.document));
r=await one(unitUpgrade,`select sum(amount_cents) n from public.order_receipts where order_id='${legacyUnits.oldOrder}'`);
check('upgrading physical units preserves every actual payment',num(r.n)===10_000);
await unitUpgrade.exec(`select public.choose_purchase_option('${legacyUnits.relistedOrder}','immediate'); update public.item_units set status='sold' where item_id='${legacyUnits.relisted.id}' and unit_number=1`);
check('a legacy draft cannot pay for a unit already marked sold',await refuses(unitUpgrade,`select public.confirm_order_paid('${legacyUnits.relistedOrder}',100000,'bank_transfer')`));
await unitUpgrade.exec(`update public.item_units set status='listed' where item_id='${legacyUnits.relisted.id}' and unit_number=1; select public.confirm_order_paid('${legacyUnits.relistedOrder}',100000,'bank_transfer')`);
r=await one(unitUpgrade,`select o.status,o.sold_total_cents,i.available_quantity from public.orders o join public.order_lines l on l.order_id=o.id join public.items i on i.id=l.item_id where o.id='${legacyUnits.relistedOrder}'`);
check('a manually relisted legacy draft can still settle only its held unit',r.status==='paid' && num(r.sold_total_cents)===100_000 && r.available_quantity===6);
await unitUpgrade.exec(`select public.void_order('${legacyUnits.benchOrder}','Release historical workshop hold')`);
r=await one(unitUpgrade,`select status from public.item_units where item_id='${legacyUnits.bench.id}'`);
check('cancelling a historical hold preserves a subsequent workshop move',r.status==='refurbishing');
r=await one(unitUpgrade,`select count(*) n from public.item_units where item_id='${legacyUnits.empty.id}' and retired_at is null`);
check('an existing zero count does not acquire invented available stock',num(r.n)===0);
await unitUpgrade.close();

console.log('\nCATALOGUE, REQUEST MATCHING AND CHECKOUT');
check('the active catalogue has 20 categories and 46 subcategories',
  num((await one(db,'select count(*) n from public.categories where active')).n)===20 &&
  num((await one(db,'select count(*) n from public.subcategories where active')).n)===46);
const deskCategory=(await one(db,"select id from public.categories where slug='office-furniture'")).id;
const deskSub=(await one(db,"select id from public.subcategories where slug='office-desks'")).id;
const electronicsCategory=(await one(db,"select id from public.categories where slug='appliances-electronics'")).id;
const woodTag=(await one(db,"select id from public.tags where slug='wood'")).id;
const desk=await make('Wooden office desk',80_000,0,0);
const computer=await make('Desktop computer for an office desk',50_000,0,0);
await db.exec(`update public.items set category_id='${deskCategory}',subcategory_id='${deskSub}' where id='${desk.id}';
 update public.items set category_id='${electronicsCategory}',subcategory_id=null where id='${computer.id}';
 insert into public.item_tags(item_id,tag_id) values('${desk.id}','${woodTag}'),('${computer.id}','${woodTag}')`);
const requestLead=(await one(db,"insert into public.leads(full_name,email,source,email_consent_at) values('Request example','request@example.test','walk_in',now()) returning id")).id;
const want=(await one(db,`insert into public.lead_interests(lead_id,category_id,subcategory_id,description,budget_max_cents,min_grade)
 values('${requestLead}','${deskCategory}','${deskSub}','Wooden desk',90000,'B') returning id`)).id;
const canMatch=async item => (await one(db,`select app.request_matches_item(w,i) allowed from public.lead_interests w,public.items i where w.id='${want}' and i.id='${item.id}'`)).allowed;
check('a desk request accepts a desk meeting its requirements',await canMatch(desk));
check('a desk request rejects a computer sharing its words and material tag',!await canMatch(computer));
let matched=await all(db,`select item_id from public.stock_matching_interest('${want}')`);
check('the customer panel includes the desk and excludes the computer',matched.some(x=>x.item_id===desk.id) && !matched.some(x=>x.item_id===computer.id));
let interested=await all(db,`select lead_id from public.leads_wanting_item('${computer.id}')`);
check('the item panel also excludes the desk customer from computer matches',!interested.some(x=>x.lead_id===requestLead));
await db.exec(`select public.match_item_to_leads('${computer.id}')`);
check('the unattended matcher cannot queue a computer for a desk request',num((await one(db,`select count(*) n from public.outreach_messages where lead_id='${requestLead}' and item_id='${computer.id}' and state='queued'`)).n)===0);
await db.exec(`update public.lead_interests set category_id=null,subcategory_id=null,description='desk for my computer' where id='${want}'`);
check('an unstructured request for a computer desk still rejects computers',!await canMatch(computer) && await canMatch(desk));
await db.exec(`update public.lead_interests set description='wooden desk',category_id='${deskCategory}',subcategory_id='${deskSub}',budget_max_cents=79000 where id='${want}'`);
check('the maximum budget is respected even just below the price',!await canMatch(desk));
check('the item panel respects the same budget limit',(await all(db,`select lead_id from public.leads_wanting_item('${desk.id}')`)).every(x=>x.lead_id!==requestLead));
await db.exec(`update public.lead_interests set budget_max_cents=90000,min_grade='A' where id='${want}'`);
check('the minimum condition is enforced',!await canMatch(desk));
await db.exec(`update public.lead_interests set min_grade='B' where id='${want}'; insert into public.lead_interest_tags(interest_id,tag_id) select '${want}',id from public.tags where slug='adjustable'`);
check('a missing must-have tag prevents a match',!await canMatch(desk));
await db.exec(`insert into public.item_tags(item_id,tag_id) select '${desk.id}',id from public.tags where slug='adjustable'`);
check('adding the required feature makes the right type eligible',await canMatch(desk));
await db.exec(`update public.lead_interests set description='plastic desk' where id='${want}'`);
check('explicit material requirements cannot be replaced by unrelated words',!await canMatch(desk));
await db.exec(`update public.lead_interests set description='desk without plastic' where id='${want}'`);
check('negative material requirements remain usable',await canMatch(desk));
check('a subcategory cannot be saved under an unrelated category',await refuses(db,`update public.items set category_id='${electronicsCategory}' where id='${desk.id}'`));
let custom=(await one(db,`select (public.add_catalogue_tag('Cable tray','${deskCategory}')).*`));
check('staff can add a missing tag scoped to the selected category',custom.name==='Cable tray' && custom.category_ids.includes(deskCategory));
custom=(await one(db,`select (public.add_catalogue_tag('  CABLE   TRAY  ','${electronicsCategory}')).*`));
check('reusing a tag preserves its identity and adds the appropriate category',custom.category_ids.includes(deskCategory) && custom.category_ids.includes(electronicsCategory));
check('anonymous users cannot add catalogue tags',!(await one(db,"select has_function_privilege('anon','public.add_catalogue_tag(text,uuid)','execute') allowed")).allowed);

await db.exec(`delete from public.lead_interest_tags where interest_id='${want}'; update public.lead_interests set description='desk',subcategory_id=null where id='${want}'`);
await db.exec(`select public.match_item_to_leads('${desk.id}')`);
check('a clear item type in a broad-category request queues the right newly loaded stock',num((await one(db,`select count(*) n from public.outreach_messages where interest_id='${want}' and item_id='${desk.id}' and state='queued'`)).n)===1);

const manual=await newAgreement('Manual delivery cash example',100_000,'immediate');
await db.exec(`update public.orders set delivery=true,delivery_address='1 Test Road',delivery_km=100,delivery_fee_mode='distance',sales_channel='bobshop',sales_channel_reference='PLATFORM-TEST' where id='${manual.id}'`);
await db.exec(`update public.orders set delivery_fee_mode='manual',delivery_fee_cents=65000 where id='${manual.id}'`);
let manualOrder=await one(db,`select * from public.orders where id='${manual.id}'`);
check('R650 replaces the calculator fee and clears the distance',num(manualOrder.delivery_fee_cents)===65_000 && manualOrder.delivery_km===null);
await db.exec(`update public.orders set notes='Retain the manual charge' where id='${manual.id}'`);
check('unrelated saves preserve the manual delivery charge',num((await one(db,`select delivery_fee_cents f from public.orders where id='${manual.id}'`)).f)===65_000);
check('negative manual delivery charges are refused',await refuses(db,`update public.orders set delivery_fee_cents=-1 where id='${manual.id}'`));
await db.exec(`select public.confirm_order_paid('${manual.id}',100000,'cash','CASH-TEST')`);
manualOrder=await one(db,`select * from public.orders where id='${manual.id}'`);
check('a normal sale can be paid in cash with exactly one delivery charge',manualOrder.status==='paid' && manualOrder.payment_method==='cash' && num(manualOrder.charged_total_cents)===165_000);
check('sales channel and platform reference survive payment independently',manualOrder.sales_channel==='bobshop' && manualOrder.sales_channel_reference==='PLATFORM-TEST' && manualOrder.payment_reference==='CASH-TEST');
await db.exec(`select public.issue_invoice('${manual.id}','invoice','${issuer()}'::jsonb)`);
let manualDoc=await latestDocument(manual.id);
check('the invoice contains the manual fee and reconciles the cash receipt',manualDoc.d.delivery.fee_cents===65_000 && manualDoc.d.total_cents===165_000 && manualDoc.d.received_cents===165_000 && manualDoc.d.balance_cents===0 && checkInvoiceTotals(manualDoc.d)===null);
const partialManual=await newAgreement('Manual charge plan example',100_000,'layby');
await db.exec(`update public.orders set delivery=true,delivery_address='1 Test Road',delivery_fee_mode='manual',delivery_fee_cents=65000 where id='${partialManual.id}';
 select public.save_sale_plan('${partialManual.id}','layby',100000,'${dateSA}',2,15,10000,null);
 select public.issue_invoice('${partialManual.id}','proforma','${issuer()}'::jsonb)`);
await receipt(partialManual.id,10_000,false,'cash');
let manualBalance=await balanceFor(partialManual.id);
manualDoc=await latestDocument(partialManual.id);
check('partial Cash payments reduce the balance including manual delivery',manualBalance.received===10_000 && manualBalance.balance===155_000 && manualDoc.d.received_cents===10_000 && manualDoc.d.balance_cents===155_000);
await db.exec(`update public.orders set delivery_fee_mode='distance',delivery_km=10 where id='${partialManual.id}'`);
manualBalance=await balanceFor(partialManual.id);
check('switching back to the calculator replaces the manual fee',num(manualBalance.order.delivery_fee_cents)===25_000 && manualBalance.balance===115_000);
await db.exec(`update public.orders set delivery=false where id='${partialManual.id}'`);
check('switching to collection removes the delivery charge',num((await one(db,`select delivery_fee_cents f from public.orders where id='${partialManual.id}'`)).f)===0);
check('unsupported sales channels are refused',await refuses(db,`update public.orders set sales_channel='unknown' where id='${partialManual.id}'`));
await db.exec(`update public.orders set sales_channel='gumtree',sales_channel_reference='GT-TEST' where id='${partialManual.id}'; update public.orders set sales_channel='warehouse' where id='${partialManual.id}'`);
check('switching to Warehouse clears an obsolete platform reference',(await one(db,`select sales_channel_reference r from public.orders where id='${partialManual.id}'`)).r===null);

await signIn(db,'staff');
await db.exec('set role authenticated');
await db.exec(`update public.orders set sales_channel='gumtree',sales_channel_reference='STAFF-TEST',delivery=true,delivery_fee_mode='manual',delivery_fee_cents=65000,delivery_address='1 Test Road' where id='${partialManual.id}'`);
const staffCheckout=await one(db,`select sales_channel,sales_channel_reference,delivery_fee_cents from public.orders where id='${partialManual.id}'`);
check('ordinary approved staff can save channel, reference and manual delivery through column grants',staffCheckout.sales_channel==='gumtree' && staffCheckout.sales_channel_reference==='STAFF-TEST' && num(staffCheckout.delivery_fee_cents)===65000);
await db.exec('reset role');

console.log('\nUPGRADING THE EXISTING CATALOGUE');
let legacyCatalogue;
const catalogueUpgrade=await build({before:'20261019103358_catalogue_groups_and_searchable_tags.sql',seed:async oldDb=>{
  await signIn(oldDb);
  const prep=await one(oldDb,"select c.id category,s.id subcategory from public.categories c join public.subcategories s on s.category_id=c.id where s.slug='preparation-slicers'");
  const machine=await one(oldDb,`insert into public.items(title,category_id,subcategory_id,description,condition_grade,list_price_cents,stock_quantity,status)
    values('Food wrapping machine','${prep.category}','${prep.subcategory}','Legacy item for catalogue migration testing.','B',120000,3,'listed') returning id,sku`);
  const buyer=(await one(oldDb,"insert into public.leads(full_name,email) values('Migration example','migration@example.test') returning id")).id;
  const interest=(await one(oldDb,`insert into public.lead_interests(lead_id,category_id,subcategory_id,description) values('${buyer}','${prep.category}','${prep.subcategory}','Food wrapping machine') returning id`)).id;
  const sale=await one(oldDb,`insert into public.orders(lead_id) values('${buyer}') returning id`);
  await oldDb.exec(`select public.add_order_line('${sale.id}',null,'${machine.id}',1); select public.choose_purchase_option('${sale.id}','layby');
    select public.save_sale_plan('${sale.id}','layby',120000,'${dateSA}',2,15,10000,null);
    select public.record_order_receipt('${sale.id}',10000,'bank_transfer','OLD-TEST','${dateSA}',gen_random_uuid(),false)`);
  legacyCatalogue={machine,interest,sale};
}});
let upgradedCatalogue=await one(catalogueUpgrade,`select c.slug category,s.slug subcategory,i.available_quantity from public.items i join public.categories c on c.id=i.category_id join public.subcategories s on s.id=i.subcategory_id where i.id='${legacyCatalogue.machine.id}'`);
check('existing wrapping machines move to Food Preparation & Packaging / Packaging Equipment',upgradedCatalogue.category==='preparation' && upgradedCatalogue.subcategory==='preparation-wrapping');
check('an unambiguous legacy request follows the same corrected item type',(await one(catalogueUpgrade,`select s.slug from public.lead_interests w join public.subcategories s on s.id=w.subcategory_id where w.id='${legacyCatalogue.interest}'`)).slug==='preparation-wrapping');
check('catalogue changes preserve held physical units and free quantity',upgradedCatalogue.available_quantity===2 && num((await one(catalogueUpgrade,`select count(*) n from public.order_lines where order_id='${legacyCatalogue.sale.id}'`)).n)===1);
check('historical sales channels remain unrecorded instead of being guessed',(await one(catalogueUpgrade,`select sales_channel from public.orders where id='${legacyCatalogue.sale.id}'`)).sales_channel===null);
check('catalogue migration preserves actual receipts and agreed totals',num((await one(catalogueUpgrade,`select sum(amount_cents) n from public.order_receipts where order_id='${legacyCatalogue.sale.id}'`)).n)===10000 && num((await one(catalogueUpgrade,`select charged_total_cents n from public.orders where id='${legacyCatalogue.sale.id}'`)).n)===120000);
await catalogueUpgrade.close();

{
console.log("\nPRIVATE NOTES, UNIT PRICES AND QUOTES");
await signIn(db);
const pricedListing = await make('Unit priced fixture', 50_000, 0, 0);
const customerWithBilling = await one(db, `insert into public.leads(full_name,email,vat_number,business_registration_number,billing_address)
  values('Billing Fixture','billing-fixture@example.test','VAT-FIXTURE','REG-FIXTURE','Billing address fixture') returning id`);
await db.exec(`update public.items set stock_quantity=3,private_notes='Item notes fixture' where id='${pricedListing.id}'`);
const quoteId = (await one(db,"select public.open_quote() id")).id;
await db.exec(`select public.set_quote_customer('${quoteId}','${customerWithBilling.id}');
  select public.add_quote_units('${quoteId}',1,'${pricedListing.sku}.2');
  select public.add_quote_units('${quoteId}',1,'${pricedListing.sku}.3')`);
const pricedLines = await all(db,`select id,unit_code from public.quote_lines where quote_id='${quoteId}' order by position`);
await db.exec(`select public.change_quote_line('${quoteId}','${pricedLines[0].id}',20000);
  select public.change_quote_line('${quoteId}','${pricedLines[1].id}',70000);
  select public.issue_quote('${quoteId}','${issuer()}'::jsonb)`);
const quoteDoc = (await one(db,`select document from public.quotes where id='${quoteId}'`)).document;
const pricedListingCount = async () => (await one(db,`select available_quantity from public.items where id='${pricedListing.id}'`)).available_quantity;
check('a quote uses exact physical numbers and leaves all stock available',
  await pricedListingCount()===3 && quoteDoc.lines.map(l=>l.code).join()===`${pricedListing.sku}.2,${pricedListing.sku}.3`);
check('quote amounts and billing details are frozen at issue',
  checkInvoiceTotals(quoteDoc)===null && quoteDoc.customer.vat_number==='VAT-FIXTURE' &&
  quoteDoc.customer.business_registration_number==='REG-FIXTURE' && quoteDoc.customer.address==='Billing address fixture' &&
  quoteDoc.total_cents===90000 && !quoteDoc.issuer.bank && !JSON.stringify(quoteDoc).includes('Item notes fixture'));
check('an issued quote cannot be edited',await refuses(db,`select public.change_quote_line('${quoteId}','${pricedLines[0].id}',99)`));

const competing = await one(db,`insert into public.orders(lead_id) values('${testBuyer.id}') returning id`);
await db.exec(`select public.add_order_line('${competing.id}','${pricedListing.sku}.3')`);
let orderCount = num((await one(db,"select count(*) n from public.orders")).n);
check('conversion rolls back the whole order if one quoted unit has been taken',
  await refuses(db,`select public.convert_quote('${quoteId}')`) && await pricedListingCount()===2 &&
  num((await one(db,"select count(*) n from public.orders")).n)===orderCount);
await db.exec(`select public.remove_order_line('${competing.id}','${pricedListing.id}')`);
const convertedId = (await one(db,`select public.convert_quote('${quoteId}') id`)).id;
check('quote conversion is idempotent and holds only the quoted units',
  await pricedListingCount()===1 && (await one(db,`select public.convert_quote('${quoteId}') id`)).id===convertedId);
const convertedLines = await all(db,`select id,unit_code,list_price_cents,agreed_price_cents from public.order_lines where order_id='${convertedId}' order by position`);
check('conversion keeps asking prices and applies each quoted selling price',
  convertedLines.map(l=>l.unit_code).join()===pricedLines.map(l=>l.unit_code).join() &&
  convertedLines.map(l=>num(l.agreed_price_cents)).join()==='20000,70000' &&
  convertedLines.every(l=>num(l.list_price_cents)===50000));
await db.exec(`select public.choose_purchase_option('${convertedId}','immediate');
  update public.orders set notes='Printed agreement fixture' where id='${convertedId}';
  select public.set_order_private_notes('${convertedId}','Order notes fixture');
  select public.issue_invoice('${convertedId}','proforma','${issuer()}'::jsonb)`);
const priorPriceDoc = await latestDocument(convertedId);
await db.exec(`select public.set_order_line_price('${convertedId}','${convertedLines[0].id}',25000)`);
const revisedPriceDoc = await latestDocument(convertedId);
check('a unit edit revises document lines without rewriting earlier documents',
  priorPriceDoc.id!==revisedPriceDoc.id && revisedPriceDoc.d.lines.map(l=>l.unit_cents).join()==='25000,70000' &&
  (await one(db,`select document d from public.order_invoices where id='${priorPriceDoc.id}'`)).d.total_cents===90000 &&
  revisedPriceDoc.d.total_cents===95000 && checkInvoiceTotals(revisedPriceDoc.d)===null);
check('invoice notes still print and private notes stay out of documents',
  revisedPriceDoc.d.note==='Printed agreement fixture' && !JSON.stringify(revisedPriceDoc.d).includes('notes fixture'));
check('a manual payment amount cannot override the sum of the unit prices',
  await refuses(db,`select public.confirm_order_paid('${convertedId}',90000,'cash','TEST-WRONG')`));
await db.exec(`select public.confirm_order_paid('${convertedId}',95000,'cash','TEST-EXACT');
  select public.set_order_private_notes('${convertedId}','Private after payment')`);
const paidExactLines = await all(db,`select sold_price_cents from public.order_lines where order_id='${convertedId}' order by position`);
check('payment records actual unit prices and leaves the public asking price unchanged',
  paidExactLines.map(l=>num(l.sold_price_cents)).join()==='25000,70000' && await pricedListingCount()===1 &&
  num((await one(db,`select list_price_cents n from public.public_items where id='${pricedListing.id}'`)).n)===50000);
check('private notes stay editable after payment and money stays fixed',
  (await one(db,`select private_notes,status from public.orders where id='${convertedId}'`)).private_notes==='Private after payment' &&
  await refuses(db,`select public.set_order_line_price('${convertedId}','${convertedLines[0].id}',999)`));
const paidUnitInvoice = await latestDocument(convertedId);
await db.exec(`select public.reopen_order('${convertedId}');
  select public.set_order_line_price('${convertedId}','${convertedLines[0].id}',30000)`);
const correctedUnitInvoice = await latestDocument(convertedId);
check('a reopened unit-priced sale can change its total without rewriting the paid invoice',
  correctedUnitInvoice.d.total_cents===100000 && correctedUnitInvoice.d.received_cents===95000 &&
  correctedUnitInvoice.d.balance_cents===5000 &&
  (await one(db,`select document d from public.order_invoices where id='${paidUnitInvoice.id}'`)).d.total_cents===95000);
check('the old draft action cannot bypass the balance check on a reopened sale',
  await refuses(db,`select public.remove_order_line('${convertedId}','${pricedListing.id}','${convertedLines[0].id}')`));
await db.exec(`select public.confirm_order_paid('${convertedId}',100000,'cash','TEST-CORRECTION')`);
const correctedReceipts = await all(db,`select amount_cents from public.order_receipts where order_id='${convertedId}' order by amount_cents`);
check('confirming the corrected unit prices records only the difference',
  correctedReceipts.map(r=>num(r.amount_cents)).join()==='5000,95000');
check('anonymous access cannot read notes, customers, quotes or consignment statements',
  !(await one(db,`select (has_column_privilege('anon','public.items','private_notes','select')
    or has_column_privilege('anon','public.leads','vat_number','select')
    or has_column_privilege('anon','public.orders','private_notes','select')
    or has_table_privilege('anon','public.quotes','select')
    or has_table_privilege('anon','public.consignment_unit_accounts','select')
    or has_function_privilege('anon','public.consignment_statement(uuid)','execute')) allowed`)).allowed);
await db.exec("set role authenticated");
await db.exec(`update public.items set private_notes='Updated by staff' where id='${pricedListing.id}'`);
check('approved staff can edit a product private note through the column grant',
  (await one(db,`select private_notes from public.items where id='${pricedListing.id}'`)).private_notes==='Updated by staff');
await db.exec("reset role");

console.log("\nCONSIGNMENT RECEIPTS AND SETTLEMENTS");
const consigned = await make('Consignment stock fixture',100_000,0,0);
await db.exec(`update public.items set stock_quantity=3 where id='${consigned.id}'`);
const consignee = await one(db,"insert into public.consignment_suppliers(name,private_notes,payment_details) values('Consignment fixture','Profile notes fixture','Payment details fixture') returning id");
const receivedBatch = await one(db,`insert into public.consignment_batches(supplier_id,received_on,supplier_bps,expense_treatment)
  values('${consignee.id}','${dateSA}',6000,'deduct_before_split') returning id,code,take_more_bps`);
const laterBatch = await one(db,`insert into public.consignment_batches(supplier_id,received_on,supplier_bps,expense_treatment)
  values('${consignee.id}','${dateSA}',4500,'payer_absorbs') returning id,code,take_more_bps`);
const consignedUnits = await all(db,`select id,code from public.item_units where item_id='${consigned.id}' order by unit_number`);
const [firstUnit,secondUnit,thirdUnit] = consignedUnits;
await db.exec(`select public.assign_consignment_units('${consigned.id}','${receivedBatch.id}',array['${firstUnit.id}','${secondUnit.id}']::uuid[])`);
check('batches have distinct numbers and independent supplier and Take More shares',
  receivedBatch.code!==laterBatch.code && receivedBatch.take_more_bps===4000 && laterBatch.take_more_bps===5500);
check('a received numbered unit cannot silently change supplier agreement',
  await refuses(db,`select public.assign_consignment_units('${consigned.id}','${laterBatch.id}',array['${firstUnit.id}']::uuid[])`));
check('consignment inventory history survives a delete attempt',
  await refuses(db,`delete from public.items where id='${consigned.id}'`));
const expenseKey = (await one(db,"select gen_random_uuid() id")).id;
const expenseEntry = `select public.record_consignment_expense('${expenseKey}','${receivedBatch.id}','repairs','take_more',10000,'${dateSA}','Test repair',array['${firstUnit.id}']::uuid[])`;
await db.exec(expenseEntry);
await db.exec(expenseEntry);
await db.exec(`select public.record_consignment_expense(gen_random_uuid(),'${receivedBatch.id}','cleaning','supplier',101,'${dateSA}','Shared cost fixture',array['${firstUnit.id}','${secondUnit.id}','${secondUnit.id}']::uuid[])`);
check('a retry and a repeated unit in the allocation do not count charges twice',
  num((await one(db,`select sum(amount_cents) n from public.consignment_expenses where batch_id='${receivedBatch.id}'`)).n)===10101 &&
  num((await one(db,`select sum(amount_cents) n from public.consignment_expense_units where batch_id='${receivedBatch.id}'`)).n)===10101);
check('an owned unit cannot take a consignment expense',
  await refuses(db,`select public.record_consignment_expense(gen_random_uuid(),'${receivedBatch.id}','repairs','take_more',1000,'${dateSA}',null,array['${thirdUnit.id}']::uuid[])`));

const consignmentSale = await one(db,`insert into public.orders(lead_id) values('${testBuyer.id}') returning id`);
await db.exec(`select public.add_order_line('${consignmentSale.id}','${firstUnit.code}');
  select public.choose_purchase_option('${consignmentSale.id}','layby');
  select public.save_sale_plan('${consignmentSale.id}','layby',100000,'${dateSA}',2,15,10000,null)`);
await receipt(consignmentSale.id,10000);
const unitAccount = async () => one(db,`select * from public.consignment_unit_accounts where unit_id='${firstUnit.id}'`);
check('a lay-by deposit leaves consignment proceeds out of money available for payout',
  (await unitAccount()).stock_state==='Awaiting payment' && num((await unitAccount()).supplier_earned_cents)===0 &&
  await refuses(db,`select public.record_consignment_payout(gen_random_uuid(),'${consignee.id}',1,'${dateSA}','eft','TEST')`));
await receipt(consignmentSale.id,90000);
const settled = await unitAccount();
const costForUnit = num(settled.expenses_cents);
const paidBySupplier = costForUnit-10000;
const splitGoods = 100000-costForUnit;
const supplierShare = Math.round(splitGoods*0.6);
check('settlement deducts allocated costs once, splits net proceeds and records reimbursement separately',
  settled.stock_state==='Sold' && num(settled.selling_price_cents)===100000 &&
  num(settled.supplier_share_cents)===supplierShare && num(settled.take_more_share_cents)===splitGoods-supplierShare &&
  num(settled.supplier_reimbursed_cents)===paidBySupplier && num(settled.supplier_earned_cents)===supplierShare+paidBySupplier);
const payoutRequest = (await one(db,"select gen_random_uuid() id")).id;
const payoutEntry = `select public.record_consignment_payout('${payoutRequest}','${consignee.id}',20000,'${dateSA}','eft','TEST-PAYOUT')`;
await db.exec(payoutEntry);
await db.exec(payoutEntry);
check('partial payouts are idempotent and cannot exceed the outstanding balance',
  num((await one(db,`select sum(amount_cents) n from public.consignment_payouts where supplier_id='${consignee.id}'`)).n)===20000 &&
  await refuses(db,`select public.record_consignment_payout(gen_random_uuid(),'${consignee.id}',99999,'${dateSA}','eft','TEST-EXCESS')`));
await db.exec(`select public.void_order('${consignmentSale.id}','Test returned sale')`);
await receipt(consignmentSale.id,100000,true);
const statement = (await one(db,`select public.consignment_statement('${consignee.id}') data`)).data;
check('a cancelled and refunded sale reverses earnings and preserves payout and sale history',
  statement.units.every(u=>u.supplier_earned_cents===0) && statement.payouts.length===1 &&
  statement.cancellations.length===1 && statement.cancellations[0].selling_price_cents===100000);
await db.exec(`select public.return_consignment_unit('${firstUnit.id}')`);
check('a supplier return removes only that unit and keeps its numbered history',
  (await unitAccount()).stock_state==='Returned' &&
  (await one(db,`select available_quantity n from public.items where id='${consigned.id}'`)).n===2);
}


console.log('\nMIGRATING TO THE REVISED CATEGORIES');
const retainedFixtures = [];
const migratedInterests = {};
const revisedCatalogue = await build({before:'20261201082150_revised_catalogue_classification.sql',seed:async oldDb => {
  await signIn(oldDb);
  const cases = [
    ['Office chair','seating','seating-dining-chairs','office-furniture','office-chairs',null],
    ['Patio table','outdoor-garden','outdoor-furniture','tables-desks','tables-outdoor-patio','outdoor-furniture'],
    ['Dressing table','beds-bedroom','beds-bedsides','beds-bedroom','beds-dressing-tables','bedside-dressing-tables'],
    ['Bedside or dressing table','beds-bedroom','beds-bedsides','beds-bedroom',null,'bedside-dressing-tables'],
    ['Legacy television','appliances-electronics','electronics-tv-audio','appliances-electronics',null,'tvs-audio'],
    ['Cold room','refrigeration','refrigeration-cold-rooms','refrigeration',null,'cold-room'],
    ['Sandwich press','cooking','cooking-other','cooking','cooking-grills','sandwich-press'],
    ['Extractor fan','kitchenware-accessories','kitchenware-extraction','extraction-ventilation',null,'extractor-fans'],
  ];
  for (const [title,oldCategory,oldSub,category,subcategory,classification] of cases) {
    const {rows:[item]} = await oldDb.query(`insert into public.items(title,category_id,subcategory_id,description,condition_grade,
      stock_quantity,list_price_cents,retail_price_cents,specs,status)
      select $1,c.id,s.id,'A classified stock migration fixture with enough detail.','B',2,12345,23456,
        '{"segments":["homestaging","industrial-kitchen"]}','listed'
      from public.categories c join public.subcategories s on s.category_id=c.id
      where c.slug=$2 and s.slug=$3 returning id,sku,slug`,[title,oldCategory,oldSub]);
    const photo = `${item.id}/fixture.webp`;
    await oldDb.query(`insert into public.item_media(item_id,kind,storage_path,is_placeholder) values($1,'photo',$2,false)`,[item.id,photo]);
    await oldDb.query("insert into public.item_tags(item_id,tag_id) select $1,id from public.tags where slug='wood'",[item.id]);
    await oldDb.query("update public.items set published_at=now() where id=$1",[item.id]);
    const units = (await oldDb.query("select code from public.item_units where item_id=$1 order by unit_number",[item.id])).rows.map(row => row.code);
    retainedFixtures.push({ ...item, title, category, subcategory, classification, photo, units });
  }
  const { id: buyer } = await one(oldDb,"insert into public.leads(full_name,email) values('Legacy category fixture','legacy-category@example.test') returning id");
  for (const [key, oldSub, description] of [
    ['headboard', 'beds-headboards', 'Headboard'], ['outdoor', 'outdoor-furniture', 'Outdoor furniture']
  ]) {
    const { id } = await one(oldDb,`insert into public.lead_interests(lead_id,category_id,subcategory_id,description)
      select $1,category_id,id,$2 from public.subcategories where slug=$3 returning id`,[buyer,description,oldSub]);
    migratedInterests[key] = id;
  }
}});
for (const item of retainedFixtures) {
  const row = (await revisedCatalogue.query(`select i.*,c.slug category,s.slug subcategory,
    (select array_agg(u.code order by u.unit_number) from public.item_units u where u.item_id=i.id) units,
    (select array_agg(t.slug) from public.item_tags it join public.tags t on t.id=it.tag_id where it.item_id=i.id) tags
    from public.items i join public.categories c on c.id=i.category_id
    left join public.subcategories s on s.id=i.subcategory_id where i.id=$1`,[item.id])).rows[0];
  check(`reclassifies ${item.title} using its recorded type and preserves its stock data`,
    row.category===item.category && row.subcategory===item.subcategory && row.sku===item.sku && row.slug===item.slug &&
    row.available_quantity===2 && num(row.list_price_cents)===12345 && num(row.retail_price_cents)===23456 &&
    row.published_at!==null && row.specs.segments.length===2 && row.units.join()===item.units.join() && row.tags.includes('wood') &&
    (item.classification===null || row.tags.includes(item.classification)) &&
    (await revisedCatalogue.query("select storage_path from public.item_media where item_id=$1",[item.id])).rows[0].storage_path===item.photo);
}
const newStock = {};
for (const [key, title, subcategory] of [
  ['headboard', 'Pine headboard', 'beds-frames'],
  ['base', 'Pine bed base', 'beds-frames'],
  ['patio', 'Patio table', 'tables-outdoor-patio']
]) {
  newStock[key] = (await one(revisedCatalogue,`insert into public.items(title,category_id,subcategory_id,condition_grade,stock_quantity,list_price_cents)
    select $1,category_id,id,'B',1,20000 from public.subcategories where slug=$2 returning id`,[title,subcategory])).id;
}
const legacyMatch = async (interestId, itemId) => (await one(revisedCatalogue,`select app.request_matches_item(w,i) matches
  from public.lead_interests w,public.items i where w.id=$1 and i.id=$2`,[interestId,itemId])).matches;
check('a migrated headboard request matches an untagged new headboard and excludes a bed base',
  await legacyMatch(migratedInterests.headboard,newStock.headboard) && !(await legacyMatch(migratedInterests.headboard,newStock.base)));
check('a broad outdoor furniture request continues to match the new patio subcategory',
  await legacyMatch(migratedInterests.outdoor,newStock.patio));
await revisedCatalogue.exec('set role authenticated');
await revisedCatalogue.query(`select public.set_lead_interest_tags($1,array(select id from public.tags where slug in ('headboard','wood')))`,
  [migratedInterests.headboard]);
await revisedCatalogue.exec('reset role');
check('editing tags preserves type inference and still requires an explicitly chosen tag',
  !(await legacyMatch(migratedInterests.headboard,newStock.headboard)));
await revisedCatalogue.query("insert into public.item_tags(item_id,tag_id) select $1,id from public.tags where slug='wood'",[newStock.headboard]);
check('the new item matches once it has the explicitly chosen tag',await legacyMatch(migratedInterests.headboard,newStock.headboard));
await revisedCatalogue.close();

console.log("\nPRIVATE PURCHASE REGISTER");
const purchaseDb = await build();
const purchaseOwner = await signIn(purchaseDb, "owner");
const { id: purchaseStaff } = await one(purchaseDb, "insert into auth.users(email) values ('purchase-staff@example.test') returning id");
const { id: backupReader } = await one(purchaseDb, "insert into auth.users(email) values ('purchase-backup@example.test') returning id");
await purchaseDb.query(
  "insert into public.staff_profiles(user_id, full_name, role, approved_at) values ($1, 'Purchase Test Staff', 'staff', now())",
  [purchaseStaff]
);
await purchaseDb.query("insert into app.purchase_backup_readers(user_id) values ($1)", [backupReader]);
const becomePurchaseUser = async id => {
  await purchaseDb.exec("reset role");
  await purchaseDb.query("select set_config('request.jwt.claim.sub', $1, false)", [id]);
  await purchaseDb.exec("set role authenticated");
};
const rejectsPurchase = async (sql, args = []) => {
  try { await purchaseDb.query(sql, args); return false; } catch { return true; }
};
await becomePurchaseUser(purchaseOwner);
const { id: sellerId } = await one(purchaseDb, `insert into public.purchase_sellers
  (full_name, document_type, issuing_country, document_number, address, telephone)
  values ('Sample Seller', 'id', 'ZA', 'TEST-0123', '1 Sample Street', '0800000000') returning id`);
check("seller search masks the document", (await one(purchaseDb,
  "select document_end from public.find_purchase_sellers('TEST-0123')")).document_end === "0123");
check("normalised seller documents cannot be entered twice", await rejectsPurchase(`insert into public.purchase_sellers
  (full_name, document_type, issuing_country, document_number, address, telephone)
  values ('Sample Duplicate', 'id', 'ZA', 'test 0123', '1 Sample Street', '0800000000')`));
const batchId = crypto.randomUUID();
const createPurchase = (id, input) => purchaseDb.query("select public.save_purchase($1, $2::jsonb, false)", [id, JSON.stringify(input)]);
const inputPurchase = {
  seller_id: sellerId, staff_id: purchaseOwner, purchased_at: "2026-01-02T12:00:00+02:00",
  identity_check: "original_id", price_cents: 120000, initial_paid_cents: 10000, initial_method: "eft", initial_reference: "Test payment",
};
check("an invalid first payment fails without saving a batch", await rejectsPurchase(
  "select public.save_purchase($1, $2::jsonb, false)",
  [crypto.randomUUID(), JSON.stringify({ ...inputPurchase, initial_paid_cents: 150000 })]
));
await createPurchase(batchId, inputPurchase);
await createPurchase(batchId, inputPurchase);
const initialPurchase = await one(purchaseDb, "select purchase_number, paid_cents, balance_cents from public.purchases where id=$1", [batchId]);
check("first batch is P0003 and a retry keeps the original number and payment",
  initialPurchase.purchase_number === "P0003" && num(initialPurchase.paid_cents) === 10000 && num(initialPurchase.balance_cents) === 110000);
const secondBatch = crypto.randomUUID();
await createPurchase(secondBatch, { ...inputPurchase, initial_paid_cents: 0 });
check("next batch is P0004", (await one(purchaseDb, "select purchase_number from public.purchases where id=$1", [secondBatch])).purchase_number === "P0004");

await becomePurchaseUser(purchaseStaff);
check("ordinary staff cannot read private purchases",
  !(await one(purchaseDb, "select public.can_access_purchases() access")).access &&
  (await all(purchaseDb, "select id from public.purchases")).length === 0);
await purchaseDb.exec("set role anon");
check("anonymous callers cannot read purchases or call purchase RPCs",
  await rejectsPurchase("select id from public.purchases") && await rejectsPurchase("select public.can_access_purchases()"));
await becomePurchaseUser(purchaseStaff);
check("staff cannot grant themselves purchase access", await rejectsPurchase("select public.set_purchase_access($1,true)", [purchaseStaff]));
await becomePurchaseUser(purchaseOwner);
await purchaseDb.query("select public.set_purchase_access($1,true)", [purchaseStaff]);
await becomePurchaseUser(purchaseStaff);
check("owner can grant access to approved staff", (await one(purchaseDb, "select public.can_access_purchases() access")).access);

const purchaseLineId = crypto.randomUUID();
const lineData = {
  segment: "industrial-kitchen", description: "Synthetic mixer", brand: "Test", model: "S",
  condition: "Used", identifying_features: "Test identification", quantity: 2, price_cents: 120000,
  transport_cents: 2000, cleaning_cents: 3000, repairs_cents: 1000, repairs_note: "Synthetic repair",
};
const savePurchaseItem = (line, purchase, data) =>
  purchaseDb.query("select public.save_purchase_line($1, $2, $3::jsonb)", [line, purchase, JSON.stringify(data)]);
await savePurchaseItem(purchaseLineId, batchId, lineData);
await savePurchaseItem(purchaseLineId, batchId, lineData);
const booked = await one(purchaseDb, `select l.item_id, l.quantity, l.total_cost_cents, c.amount_cents
  from public.purchase_lines l join public.item_costs c on c.purchase_line_id=l.id where l.id=$1`, [purchaseLineId]);
check("new stock records two units and a single cost in the stock ledger",
  booked.quantity === 2 && num(booked.total_cost_cents) === 126000 && num(booked.amount_cents) === 126000);
await purchaseDb.query("delete from public.item_costs where purchase_line_id=$1", [purchaseLineId]);
check("staff cannot remove a cost owned by a purchase", (await one(purchaseDb,
  "select count(*) n from public.item_costs where purchase_line_id=$1", [purchaseLineId])).n === 1);

await purchaseDb.exec("reset role");
const { id: soldItem } = await one(purchaseDb, `insert into public.items(title,stock_quantity,status,sold_at,sale_price_cents)
  values ('Historic test item',1,'sold','2026-01-04 10:00Z',200000) returning id`);
const saleBeforeLink = await one(purchaseDb,
  "update public.item_units set sold_at='2026-01-04 10:00Z', sale_price_cents=200000 where item_id=$1 returning *", [soldItem]);
await purchaseDb.query("insert into public.item_costs(item_id,kind,amount_cents) values ($1,'auction',10000)", [soldItem]);
await becomePurchaseUser(purchaseStaff);
const historicalLine = {
  ...lineData, item_id: soldItem, unit_ids: [saleBeforeLink.id], description: "Historic test item",
  price_cents: null,
};
await savePurchaseItem(crypto.randomUUID(), secondBatch, historicalLine);
const saleAfterLink = await one(purchaseDb, "select * from public.item_units where item_id=$1", [soldItem]);
check("linking a sold unit preserves its physical row, sale price and date",
  JSON.stringify(saleBeforeLink) === JSON.stringify(saleAfterLink) && saleAfterLink.sold_at !== null);
check("linking sold stock preserves existing costs", num((await one(purchaseDb,
  "select sum(amount_cents) amount from public.item_costs where item_id=$1", [soldItem])).amount) === 10000);
check("a physical unit cannot be assigned to two purchases", await rejectsPurchase(
  "select public.save_purchase_line($1,$2,$3::jsonb)", [crypto.randomUUID(), batchId, JSON.stringify(historicalLine)]
));
const { code: soldCode } = saleAfterLink;
const matchingPurchases = await purchaseDb.query("select * from public.find_purchases($1, null, null, 0, 30)", [soldCode]);
check("the purchase can be found by the code of a sold unit", matchingPurchases.rows.some(purchase => purchase.id === secondBatch));
const firstForm = await one(purchaseDb, "select public.issue_purchase_form($1) id", [batchId]);
const retryForm = await one(purchaseDb, "select public.issue_purchase_form($1) id", [batchId]);
check("reprinting reuses an issued snapshot with the purchase number", firstForm.id === retryForm.id &&
  (await one(purchaseDb, "select snapshot->>'number' number from public.purchase_forms where id=$1", [firstForm.id])).number === "P0003");
check("payments reject invalid dates even through the RPC", await rejectsPurchase(
  "select public.record_purchase_payment($1,$2,$3::jsonb)",
  [crypto.randomUUID(), batchId, JSON.stringify({ amount_cents: 100, paid_at: "infinity", method: "cash" })]
));

const documentId = crypto.randomUUID();
await purchaseDb.query("select public.reserve_purchase_document($1,$2,$3::jsonb)", [
  documentId, batchId, JSON.stringify({ category: "signed_form", file_name: "Synthetic.pdf", content_type: "application/pdf", size_bytes: 100 }),
]);
const objectKey = `${batchId}/${documentId}`;
const objectMeta = JSON.stringify({ size: 100, mimetype: "application/pdf" });
await purchaseDb.query("insert into storage.objects(bucket_id,name,metadata) values ('purchase-evidence',$1,$2::jsonb)", [objectKey, objectMeta]);
check("staff cannot read or sign evidence through Storage", (await all(purchaseDb,
  "select id from storage.objects where bucket_id='purchase-evidence'")).length === 0);
check("document readiness requires the backup copy", await rejectsPurchase("select public.finish_purchase_document($1,$2)", [batchId, documentId]));
await purchaseDb.exec("reset role");
await purchaseDb.query("insert into storage.objects(bucket_id,name,metadata) values ('purchase-evidence-backups',$1,$2::jsonb)", [objectKey, objectMeta]);
await becomePurchaseUser(purchaseStaff);
await purchaseDb.query("select public.finish_purchase_document($1,$2)", [batchId, documentId]);
check("both copies make the signed form available in the restricted register",
  (await one(purchaseDb, "select has_signed_form, has_identity_copy from public.purchase_register_entries where purchase_id=$1 limit 1", [batchId])).has_signed_form);
check("ordinary purchase users cannot request the backup manifest", await rejectsPurchase("select public.purchase_archive_manifest()"));
await becomePurchaseUser(backupReader);
const manifest = await one(purchaseDb, "select public.purchase_archive_manifest() manifest");
check("archive identity reads the ready backup while staying outside OPS and CRM",
  manifest.manifest.purchases.length === 2 && (await all(purchaseDb, "select id from public.purchases")).length === 0 &&
  (await all(purchaseDb, "select id from public.leads")).length === 0 &&
  (await all(purchaseDb, "select id from storage.objects where bucket_id='purchase-evidence'")).length === 0 &&
  (await all(purchaseDb, "select id from storage.objects where bucket_id='purchase-evidence-backups'")).length === 1);
await becomePurchaseUser(purchaseOwner);
await purchaseDb.query("select public.set_purchase_access($1,false)", [purchaseStaff]);
await becomePurchaseUser(purchaseStaff);
check("revocation immediately removes access from an existing session", !(await one(purchaseDb,
  "select public.can_access_purchases() access")).access);
await purchaseDb.exec("reset role");
await purchaseDb.exec(`insert into app.purchase_visit_letterhead(legal_name, registration_number, telephone, physical_address)
  values ('Sample Business (Pty) Ltd', 'TEST-REGISTRATION', '0800000000', '2 Sample Street')`);
await becomePurchaseUser(purchaseOwner);
const visitDetails = {
  identity_checked_by: "Sample Verifier", identity_matched: true, identity_other: "Original test document",
  seller_capacity: "representative", authority_details: "Letter of authority on file",
  ownership_notes: "Sample provenance and disclosure", balance_due_on: "2026-02-03",
  agreed_terms: "Sample agreed terms", signed_at: "2026-01-02T11:00:00Z", seller_received_copy: true
};
const saveVisit = (batch, changes) => purchaseDb.query("select public.save_purchase($1,$2::jsonb,true)",
  [batch, JSON.stringify({ ...inputPurchase, identity_check: "other", visit_details: visitDetails, ...changes })]);
await saveVisit(batchId, {});
check("the visit records who verified identity and the seller's authority and terms", (await one(purchaseDb,
  "select visit_details from public.purchases where id=$1", [batchId])).visit_details.authority_details === visitDetails.authority_details);
check("other original identity verification requires a description", await rejectsPurchase(
  "select public.save_purchase($1,$2::jsonb,true)",
  [batchId, JSON.stringify({ ...inputPurchase, identity_check: "other", visit_details: { identity_matched: true } })]
));
const visitReceipt = crypto.randomUUID();
await purchaseDb.query("select public.record_purchase_payment($1, $2, $3::jsonb)", [
  visitReceipt, batchId, JSON.stringify({ amount_cents: 5500, paid_at: "2026-01-03T09:00:00Z", method: "cash", reference: "Second test payment" }),
]);
const issueVisit = (purchase, payments) => one(purchaseDb, "select public.issue_visit_purchase_form($1,$2::uuid[]) id",
  [purchase, payments]);
const { id: firstVisit } = await issueVisit(batchId, [visitReceipt]);
const visitForm = (await one(purchaseDb, "select snapshot from public.purchase_forms where id=$1", [firstVisit])).snapshot;
check("Paid now acknowledges the selected payment and balance includes all recorded payments",
  visitForm.paid_now_cents === 5500 && visitForm.balance_cents === 104500 &&
  visitForm.payments.length === 1 && visitForm.payments[0].id === visitReceipt);
check("the new form includes the seller's approved snapshot and excludes the seller's email and document files",
  visitForm.seller.document_number === "TEST-0123" && !Object.hasOwn(visitForm.seller, "email") &&
  visitForm.id_copy_retained === false && visitForm.template_version === 2);
check("the same visit form request reuses the same version", (await issueVisit(batchId, [visitReceipt])).id === firstVisit);
check("the visit form refuses a receipt outside the purchase or a duplicate selection",
  await rejectsPurchase("select public.issue_visit_purchase_form($1,$2::uuid[])", [secondBatch, [visitReceipt]]) &&
  await rejectsPurchase("select public.issue_visit_purchase_form($1,$2::uuid[])", [batchId, [visitReceipt, visitReceipt]]));
const { id: secondVisit } = await issueVisit(batchId, [batchId, visitReceipt]);
const combinedVisitPayments = (await one(purchaseDb, "select snapshot from public.purchase_forms where id=$1", [secondVisit])).snapshot;
check("one form can acknowledge multiple payments without changing the outstanding balance",
  combinedVisitPayments.paid_now_cents === 15500 && combinedVisitPayments.balance_cents === 104500);
const legacyPurchaseForm = (await one(purchaseDb, "select snapshot from public.purchase_forms where id=$1", [firstForm.id])).snapshot;
check("the provisional receipt remains a version-one snapshot", legacyPurchaseForm.template_version === 1 && legacyPurchaseForm.number === "P0003");

const thirdBatch = crypto.randomUUID();
await createPurchase(thirdBatch, { ...inputPurchase, initial_paid_cents: 0 });
const numberedBlank = await issueVisit(thirdBatch, []);
const blank = (await one(purchaseDb, "select snapshot from public.purchase_forms where id=$1", [numberedBlank.id])).snapshot;
check("the team can print a numbered blank visit agreement before recording the goods", blank.number === "P0005" && blank.items.length === 0);
const l1 = crypto.randomUUID();
const l2 = crypto.randomUUID();
const l3 = crypto.randomUUID();
await savePurchaseItem(l1, thirdBatch, lineData);
await savePurchaseItem(l2, thirdBatch, lineData);
await purchaseDb.query("select public.remove_purchase_line($1,$2,'Synthetic correction')", [thirdBatch,l1]);
await savePurchaseItem(l3, thirdBatch, lineData);
const latestVisit = await issueVisit(thirdBatch, []);
const remaining = (await one(purchaseDb, "select snapshot from public.purchase_forms where id=$1", [latestVisit.id])).snapshot;
check("removing an item leaves existing line numbers and does not reuse them", remaining.items.map(line => line.line_number).join() === "2,3");

const { id: anotherSeller } = await one(purchaseDb, `insert into public.purchase_sellers
  (full_name, document_type, issuing_country, document_number, address, telephone)
  values ('Second Fake Seller', 'id', 'ZA', 'TEST-9999', '3 Sample Street', '0800000000') returning id`);
check("paid purchases cannot expose their payment references to another seller", await rejectsPurchase(
  "select public.save_purchase($1,$2::jsonb,true)", [batchId, JSON.stringify({ ...inputPurchase, seller_id: anotherSeller })]
));
const identityAttachment = crypto.randomUUID();
await purchaseDb.query("select public.reserve_purchase_document($1,$2,$3::jsonb)", [
  identityAttachment, thirdBatch, JSON.stringify({ category: "identity", file_name: "Synthetic-ID.pdf", content_type: "application/pdf", size_bytes: 100 })
]);
check("the seller cannot be changed while the previous seller's documents are active", await rejectsPurchase(
  "select public.save_purchase($1,$2::jsonb,true)", [thirdBatch, JSON.stringify({ ...inputPurchase, seller_id: anotherSeller })]
));
await purchaseDb.query("update public.purchase_sellers set document_number='test 0123', address='10 Synthetic Avenue' where id=$1",[sellerId]);
await saveVisit(batchId, { refresh_seller: true });
check("address and cosmetic document corrections keep the recorded identity check", (await one(purchaseDb,
  "select identity_check from public.purchases where id=$1", [batchId])).identity_check === "other");
await purchaseDb.query("update public.purchase_sellers set document_number='TEST-0124' where id=$1",[sellerId]);
check("a new document number cannot inherit an active signed form", await rejectsPurchase(
  "select public.save_purchase($1,$2::jsonb,true)", [batchId, JSON.stringify({ ...inputPurchase, refresh_seller:true })]
));
await purchaseDb.query("select public.archive_purchase_document($1,$2,'Synthetic correction')", [batchId,documentId]);
await saveVisit(batchId, { refresh_seller: true, visit_details: { ...visitDetails, paper_id_copy_retained:true } });
const refreshed = await one(purchaseDb, "select identity_check, visit_details from public.purchases where id=$1",[batchId]);
check("a changed document requires a new identity check and copy confirmation",
  refreshed.identity_check === "pending" && !Object.hasOwn(refreshed.visit_details,"identity_matched") &&
  !Object.hasOwn(refreshed.visit_details,"paper_id_copy_retained"));
await becomePurchaseUser(purchaseStaff);
check("revoked staff cannot issue a named visit agreement",
  await rejectsPurchase("select public.issue_visit_purchase_form($1,'{}'::uuid[])", [batchId]));
await purchaseDb.close();

console.log(`\n${passed} passed, ${failures.length} failed`);
if (failures.length) {
  console.log("\nFailures:");
  failures.forEach((f) => console.log(`  - ${f}`));
  process.exit(1);
}
