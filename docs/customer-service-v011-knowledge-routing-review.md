# V0.1.1 knowledge storage and routing review

Date: 2026-12-10.
SQL candidate f3c5fe44bfcd2660c3d96161124338f91f9deba0, blob 3811eb6ee893e07efe8fcd28d330da504340859e.
Routing candidate b9f88bc4c59393bec0fa89d117b1d0e3a857ff82, blob 06151cebf172e3d35d754bf6d7e989f155d2e14a.

Five private synthetic tables (actor, source, article, revision, head), four SECURITY INVOKER functions; 33 assertions, RLS flags, no new grants, explicit rollback. Static checks only, not executed. Article fixtures are seeded rather than creating a production article endpoint. Editing replaces the current published head with a draft, intentionally fail-closed; restoring requires renewed approval. Source version is manually simulated and not connected to APP release automation. Category/product fields immutable in this fixture. Actual role permissions, publication concurrency, retention and article deletion management need separate design/verification.

21 routing reference-model checks passed and rerun from committed code. Trusted upstream authorization, intent, sensitive flag, language, quota and human assignment are simulated input signals, not implemented classifiers or verified server checks. No AI calls, no generated answers, no human assignment or notification writes. Valid retrieval yields citation candidates only, not evidence of answer correctness or complete prompt-injection resistance. The fixture retrieval uses exact substring search, limited to five results, and no external embeddings.

Admin candidate blob 3a11dce9a662b820df0ec2713f930f0bb8a3fc71, main checked 8a8d437522289ce329dfaabf433d123172875657. No changes to admin.html or main in this stage. Prior UI-only release gate remains. Next: explicit approval for execution of the 33-assertion SQL in Auth-Staging using only the five fixture tables and four functions, with independent pre/post rollback verification. No production or real member access.
