import { resetTestData } from "../src/lib/testing/local-store";

// Rebuilds the local data used by the automated tests (never used by the shipped app).
const password = process.env.TEST_PASSWORD ?? "test-only-1234";
resetTestData(password).then((s) => console.log(`Test data reset: ${s.children.length} children, ${s.teams.length} teams, ${s.rounds.length} rounds.`));
