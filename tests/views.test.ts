import { beforeAll, describe, expect, it } from "vitest";
import { applyUploadedPhoto, currentTemplate, moderatePhoto, removePhoto, updateSeason, visiblePhotoPath, type State } from "@/lib/domain";
import { buildDemoState } from "@/lib/testing/demo-data";
import { allCards, challengesVM, dashboardVM, historyVM, sharedCard, standingsRows, teamVM, type Viewer } from "@/lib/views";
import { ctxAt } from "./fixtures";

let s: State;
const NOW = new Date();
const viewerFor = (childId: string): Viewer => ({ accountId: "x", isAdmin: false, childIds: [childId], activeChildId: childId });

beforeAll(() => {
  s = buildDemoState(new Date(), "test-only-password");
}, 60_000);

describe("demo data integrity", () => {
  it("has the required shape: 20 children, 8 teams, 3 finalized + 1 open round", () => {
    expect(s.children).toHaveLength(20);
    expect(s.teams).toHaveLength(8);
    expect(s.rounds.map((r) => r.status)).toEqual(["finalized", "finalized", "finalized", "open", "upcoming", "upcoming"]);
  });
  it("every child shares the identical card; points differ", () => {
    const card = sharedCard(s);
    expect(card).toMatchObject({ overall: 90, price: 10, stats: { pac: 90, sho: 90, pas: 90, dri: 90, def: 90, phy: 90 } });
    const pts = new Set(Object.values(allCards(s, viewerFor(s.children[0].id))).map((c) => c.seasonPoints));
    expect(pts.size).toBeGreaterThan(3);
  });
  it("demonstrates all four chips (played + pending) and a transfer deduction", () => {
    const played = new Set(s.chipActivations.filter((a) => a.status === "consumed").map((a) => a.chip));
    expect([...played].sort()).toEqual(["BB", "FH", "TC", "WC"]);
    const pending = new Set(s.chipActivations.filter((a) => a.status === "active").map((a) => a.chip));
    expect([...pending].sort()).toEqual(["BB", "FH", "TC", "WC"]);
    expect(s.snapshots.some((x) => x.deduction === 4)).toBe(true);
  });
  it("Free Hit teams keep their permanent squad while history keeps the temporary one", () => {
    const fh = s.snapshots.find((x) => x.chip === "FH")!;
    const team = s.teams.find((t) => t.id === fh.teamId)!;
    expect(fh.squad!.subs.join()).not.toBe(team.squad!.subs.join());
  });
  it("no duplicate participation and standings ranks are consistent", () => {
    const keys = s.participation.map((p) => `${p.occurrenceId}:${p.playerId}`);
    expect(new Set(keys).size).toBe(keys.length);
    const { rows } = standingsRows(s, s.teams[0].id);
    const totals = rows.map((r) => r.row.total);
    expect([...totals].sort((a, b) => b - a)).toEqual(totals);
    expect(rows[0].rank).toBe(1);
  });
});

describe("child-facing privacy", () => {
  const SENSITIVE = ["القداس", "الألحان", "الكتاب", "الاعتراف", "التسميع", "confession", "participated", "countsAsParticipation", "occurrence"];
  const strip = (v: unknown) => JSON.stringify(v);

  it("no child view model leaks activity names, attendance flags or records", () => {
    const kid = s.teams[0].managerChildId;
    const v = viewerFor(kid);
    const finalized = s.rounds.find((r) => r.status === "finalized")!;
    const blobs = [
      dashboardVM(s, v, NOW),
      teamVM(s, v, s.teams[0].id, NOW),
      historyVM(s, v, s.teams[0].id, finalized.id),
      standingsRows(s, s.teams[0].id),
      allCards(s, v),
    ].map(strip);
    for (const b of blobs) for (const w of SENSITIVE) expect(b).not.toContain(w);
  });

  it("only the published, child-visible challenge is exposed as an activity", () => {
    const c = challengesVM(s);
    expect(c.items.length).toBeGreaterThan(0);
    expect(c.items.every((i) => i.title.includes("تحدّ"))).toBe(true);
    expect(strip(c)).not.toContain("القداس");
  });

  it("other managers' unsaved or pending squads are never exposed; locked squads are", () => {
    const open = s.rounds.find((r) => r.status === "open")!;
    const other = s.teams[1];
    expect(historyVM(s, viewerFor(s.teams[0].managerChildId), other.id, open.id)).toBeNull(); // open round: hidden
    const done = s.rounds.find((r) => r.status === "finalized")!;
    const h = historyVM(s, viewerFor(s.teams[0].managerChildId), other.id, done.id)!;
    expect(h.squad!.starters).toHaveLength(5);
    expect(h.provisional).toBe(false);
    // team editor payload never carries another team's draft
    expect(teamVM(s, viewerFor(s.teams[0].managerChildId), s.teams[0].id, NOW)!.draft).toBeNull();
  });

  it("history shows the shared card values of its own context", () => {
    const sx = structuredClone(s);
    sx.cardTemplates.push({ version: 2, overall: 75, stats: { pac: 70, sho: 70, pas: 70, dri: 70, def: 70, phy: 70 }, frame: "royal", createdAt: "" });
    sx.season.cardTemplateVersion = 2;
    const done = sx.rounds.find((r) => r.status === "finalized")!;
    const h = historyVM(sx, viewerFor(sx.teams[0].managerChildId), sx.teams[0].id, done.id)!;
    expect(h.card.overall).toBe(90);
    expect(sharedCard(sx).overall).toBe(75);
    expect(currentTemplate(sx).version).toBe(2);
  });
});

describe("photo visibility and approval", () => {
  it("without moderation, uploads are visible to everyone and old objects are queued for deletion", () => {
    const sx = structuredClone(s);
    const kid = sx.children[3];
    const a = applyUploadedPhoto(sx, ctxAt(NOW), kid.id, "league-1/c/a.webp");
    expect(a.deletePaths).toEqual([]);
    const b = applyUploadedPhoto(sx, ctxAt(NOW), kid.id, "league-1/c/b.webp");
    expect(b.deletePaths).toEqual(["league-1/c/a.webp"]);
    expect(visiblePhotoPath(kid, { isAdmin: false, ownsChild: false })).toBe("league-1/c/b.webp");
    const r = removePhoto(sx, ctxAt(NOW), kid.id);
    expect(r.deletePaths).toEqual(["league-1/c/b.webp"]);
    expect(visiblePhotoPath(kid, { isAdmin: true, ownsChild: true })).toBeNull();
  });

  it("with moderation, the uploader sees the pending photo; others keep the approved one (or the avatar)", () => {
    const sx = structuredClone(s);
    updateSeason(sx, ctxAt(NOW), { photoApproval: true });
    const kid = sx.children[3];
    const stranger = { isAdmin: false, ownsChild: false };
    const owner = { isAdmin: false, ownsChild: true };
    applyUploadedPhoto(sx, ctxAt(NOW), kid.id, "league-1/c/first.webp");
    expect(visiblePhotoPath(kid, owner)).toBe("league-1/c/first.webp");
    expect(visiblePhotoPath(kid, stranger)).toBeNull(); // default avatar for others
    const viewerOther = viewerFor(sx.children[9].id);
    expect(allCards(sx, viewerOther)[kid.id].photoUrl).toBeNull();
    expect(allCards(sx, viewerFor(kid.id))[kid.id]).toMatchObject({ photoPending: true });
    moderatePhoto(sx, ctxAt(NOW), kid.id, true);
    expect(visiblePhotoPath(kid, stranger)).toBe("league-1/c/first.webp");
    // a replacement stays hidden from others while the previous approved photo remains visible
    const rep = applyUploadedPhoto(sx, ctxAt(NOW), kid.id, "league-1/c/second.webp");
    expect(rep.deletePaths).toEqual([]);
    expect(visiblePhotoPath(kid, stranger)).toBe("league-1/c/first.webp");
    expect(visiblePhotoPath(kid, owner)).toBe("league-1/c/second.webp");
    const rej = moderatePhoto(sx, ctxAt(NOW), kid.id, false);
    expect(rej.deletePaths).toEqual(["league-1/c/second.webp"]);
    expect(visiblePhotoPath(kid, owner)).toBe("league-1/c/first.webp");
  });
});
