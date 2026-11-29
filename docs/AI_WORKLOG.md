# AI Worklog: Mailbox Order Manager

## 1. Planning Approach

Split the work into phases, architecture first, then implementation in
the priority order the task brief gives:

- **Phase 0:** planning and architecture. Talked through the design with
  Claude Code before writing any code, wrote it down in
  `docs/ARCHITECTURE.md`, caught a few mistakes (below), fixed them.
- **Phase 1:** project setup, database, core order logic and tests
- **Phase 2:** provider abstraction and background worker
- **Phase 3:** authentication and RBAC
- **Phase 4:** customer and admin dashboards
- **Phase 5:** final testing and bug fixes
- **Phase 6:** documentation and demo video

Small commits per phase, not one big commit at the end.

## 2. Key Claude Code Prompts

1. "yes architecture decision first". Wanted the design argued through
   before any scaffolding.
2. "yes with A but we will go step by step, no large commit". Picked the
   worker approach, set the commit discipline for the rest of the project.
3. "create architecture.md first". Put the design straight into the
   actual deliverable file instead of a separate planning doc.
4. "if one worker crashes, then how we would deal it?". Found a gap in
   the worker design.
5. "middleware alone is not sufficient for authorization... BE must
   impose RBAC". Found a gap in the auth design.

## 3. AI Mistakes and Corrections

### Issue 1: Incorrect State Transition
The architecture doc had the admin retry step written wrong. I said:
"also the state machine is: admin Failed>Retry. we made it wrong ig?
at this point check it out and fix." It was a leftover typo
(`FAILED → PROVISIONING→PENDING` instead of `FAILED → PENDING`). Fixed.

### Issue 2: Insufficient Authorization
Claude had only blocked `/admin` pages with Next.js middleware. I said:
"middleware alone is not sufficient for authorization... imagine a
customer directly calls an admin API using Postman... BE must impose
RBAC." Fixed by moving the role check into the service layer, so it's
enforced on every call, not just on page navigation.

### Issue 3: Worker Crash Recovery
The worker design stopped double-processing but had no way to recover an
order if the worker crashed mid-way. I asked: "if one worker crashes,
then how we would deal it? the crashed worker should be dealt
properly." Fixed by adding a timeout so a stuck order gets reclaimed and
resumed by another worker cycle.

## 4. Manual Changes

None yet. Will note here if anything is hand-edited instead of asked for.

## 5. Time Tracking

| Phase | Description | Time |
|---|---|---|
| 0 | Planning and architecture | 30 min |
| 1 | Project setup, database, core order logic and tests | not started |
| 2 | Provider abstraction and background worker | not started |
| 3 | Authentication and RBAC | not started |
| 4 | Customer and admin dashboards | not started |
| 5 | Final testing and bug fixes | not started |
| 6 | Documentation and demo video | not started |
| | **Total** | not started |

Filled in as each phase actually finishes.

## 6. Final Reflection

To be filled in once all phases are done.
