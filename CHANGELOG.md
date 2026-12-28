# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to
[Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added

- **Whether an allocation key is standard, with every reason**, in the four languages: while
  it is typed in the grid and in the wizard, on a key's page, in the list, when a key is
  picked for an operation or a simulation, with a simulation's results and on every
  generated key. An invalid key can be neither saved nor simulated, but stays readable. A
  non-standard one says that it must be described in an annex to the sharing form, that
  the network operator must study it and may refuse it. A community whose regulator has no
  rules reads "not evaluated". Needs crm-backend's `conformity`.
- The wizard offers the fixed specific key, whose label and help say that it is a standard
  one, and a button to add an iteration.
- "Standard keys only" when generating, ticked by default, hidden when the regulator has no
  rules. Needs allocation-key-generation's `standard_only`.
- A simulation computed before the pro rata was corrected says so, when its key is
  concerned.

- **A member can be created with its name alone** (and the first name of an individual), in
  the manager's wizard and in the form an invited person fills in. Formats are checked only
  on what is typed, an address or a manager is whole or absent, an asterisk marks what is
  required as the form stands, and the last step reminds of what is still empty without
  blocking. When editing, emptying a field clears it, and a field the record did not hold is
  never sent empty. A company number typed without a VAT number is sent as the VAT number,
  the only one the API stores. The address pipe shows an absent address as an empty text.
  A person who encodes themself, and the home page, are told that the community's manager
  completes the record: their own page is read-only.
- **An "Incomplete record" banner on a member's page** lists what is missing. "Complete"
  opens the edit wizard at the first step concerned, with the missing fields pointed at and
  the first one focused. `app-missing-fields-banner` knows nothing of members, so another
  page can reuse it. A company without a manager shows why nobody can be invited. The
  members list tags the incomplete records and filters on them;
  the dashboard's "incomplete records" row opens that filtered list.
  Needs crm-backend's `missing_fields` and `incomplete`.

- **A meter can be created with its core only**: EAN, entry date, tariff group, reading
  frequency, rate and client type. The address is whole or absent, the meter number, the
  phases, the grid operator, the powers and the production fields are optional (also in
  the meter's edit and in its records' forms, so a record without a grid operator can be
  saved), an asterisk marks what is required as the form stands, and a reminder lists
  what is still empty before saving, without blocking, in the three forms. An empty
  number box is never sent as 0; editing clears with `null` only what the meter or the
  record held, so a power emptied in a dated update is emptied in the new period instead
  of being copied from the previous one. An untouched phases card is not sent. When every
  record has ended, the dated update opens on the last one, whose values it keeps.
- **An "Incomplete record" banner on a meter's page** lists what it lacks. "Complete"
  chains the existing forms on the missing fields only (the others locked, the first one
  focused, a power of 0 counted as empty): the meter's edit form, then its record's form,
  filled in place through `PATCH /meters/data/complete`, then the holder, through the
  dated update with the holder pointed at. A form with nothing filled offers "Skip" and
  opens the next one; closing a form stops the chain, and the meter is reloaded, after a
  refused completion too. The meters list tags the incomplete meters and filters on them, also
  from `/meters?incomplete=true`, which the dashboard's new "incomplete meter records" row
  opens. Pages and lists show nothing for an absent address or number, the repair queue
  included. Needs crm-backend's `missing_fields`, `incomplete` and `meters.incomplete`.

- **A meter's records still to come can be edited and deleted**, from the "Future data"
  tab of its page. Editing opens the update form on the record, start date included and
  bounded by its neighbours, and sends only what changed; deleting asks first and
  extends the previous record over the period. A meter's only record can be edited, not
  deleted. In an operation's meters list, a row that has not started gets "Change the
  date" next to its deletion. Without blocking, they warn that moving the date prepares a
  corrective draft in the administrative space, for the manager to check and send: the
  record's form on the meter's page when the meter's entry is already with the DSO or the
  regulator (with the date they hold, when known) or its exit has a procedure under way;
  the operation's "Change the date" dialog for the entry into that operation only (it
  holds no status of an operation the meter leaves, whose exit is corrected all the
  same). Needs crm-backend's `PATCH /meters/data/future`, and its `correction_id` for a
  deferred change to stay deferred. administrative-document must ship before or with
  that crm-backend: at its earlier versions it mishandles a correction and the promised
  corrective draft does not appear.
- **A meter and its records can be dated in the past.** The calendars no longer start today
  when a meter is created, added to an operation, deactivated or has its status changed, and
  a record still to come may move to a past day. "Correct the start date", on a meter's
  current record and on a past one, moves the start of a record that has started, and
  nothing else; the dialog names the days it may take, and warns only when a corrective
  draft will be prepared. Adding meters to an operation from a day that has come offers
  "The DSO already authorises these meters": they are active from that day, with nothing to
  notify. That dialog now shows why the API refused the meters. Needs crm-backend's
  `already_authorised`, and its `PATCH /meters/data/future` for a record that has started.
- The audit log labels and filters the two actions administrative-document writes when a
  change the manager deferred has its date moved in the CRM:
  `administrative_document.change.deferral_carried` (it stays deferred) and
  `administrative_document.change.deferral_lost` (it came back in the draft), in the four
  languages.
- **An entry authorised for a later day whose exit is planned** reads authorised, no longer
  leaving, until its first day. Its badge gives both days ("Authorised, effective …, active
  until …"), and moving its exit still warns of the procedure under way, as for a pending
  entry with a last day. Moving an entry already sent whose exit is filed too now warns that
  the entry was sent. Goes with administrative-document's `engine/timeline.py`.
- **A meter in force with a comeback planned reads in force**, in the lists and on its page.
  The dialogs about one record (its form, "Change the date", "Correct the start date") read
  the status on that record's own days instead of today's, so moving the comeback still
  warns that it was sent. "Correct the start date" now warns for a meter without any record
  still to come too. In an operation's list of rows to come, a comeback shows where it
  stands on its own first day, not the stay in progress. Needs the crm-backend that reads
  the status as of today.
- **Marking a procedure as sent warns while the starting state is not confirmed**, with a
  button to its page: what is sent before reaches its recipient (DSO or regulator) before
  what the confirmation finds left to notify, and that order cannot be corrected afterwards.
  Sending stays possible.

- **Simulating or generating a key from a file no longer depends on column names.**
  Both forms take RESA's workbook, ORES's consumption and production files, or a
  table of one's own (1 to 3 files, 50 MB in total), say what was read in them, warn
  about missing readings (counted as 0), repaired values and columns without an EAN,
  and then
  ask which column is whose: the key's participants for a simulation, the meters to
  include and their name in the key for a generation. Equal names are matched
  already, holders are shown beside the EANs, and the launch waits for a complete
  matching. A panel states the accepted formats, with a template to download
  (`public/templates/`, Excel and CSV). Needs crm-backend's
  `POST /sharing_operations/consumptions/normalize` and the `column_mapping` field of
  simulation-key and allocation-key-generation: deploy those first.
- The detail of a simulation or of a generation shows the columns that were used, and
  says in the reader's language why a file could not be used.
- The `simulation-run` and `algorithm-generate` in-app tours lose their step on the
  name of the injection column, a field that no longer exists, and are hidden until
  they are regenerated with a step on the matching of the columns
  (`HIDDEN_TOURS`, which can now tell a regenerated tour by the hash of its file).

- **The consumption upload takes ORES's files**: the picker offers `.csv` beside
  RESA's workbook, and a line under the drop zone says what to upload (RESA: the
  monthly workbook; ORES: both monthly files, consumption and production, one
  after the other in any order). The backend recognises the file by its content.

- **The territory of a sharing operation follows its type**, in both edit dialogs
  through one shared component (`sharing-operation-territory-fields`): one commune
  and the building's address for a sharing within a building (picking the address
  in the register fills in the commune), one commune for a CER unless a legal
  ground is chosen, any number for a CEC, and neighbourhoods per commune for CER
  and CEC. The operation page, the operations list and the public directory show
  the neighbourhoods; the building's address and the ground only on the page.
- Adding meters to an operation lists those whose address looks outside its
  territory (another building, or a postcode of no covered commune). A warning:
  they can still be added.
- The `sharing-op-update` in-app tour turns the operation into a CEC before adding
  a second commune (`public/tours/` regenerated from the e2e scenarios).

- `/email/logo.png`: the logo of the app's emails (notification-dispatch). Emails
  already sent point at it, so the path must not change.

### Changed

- **The injection percentage is the share of what is still available at that iteration**,
  100 % by default, and moves to the advanced options, which say that any other value makes
  a key non-standard. What is stored has not changed: a key saved as 100 / 0 / 0 reads
  100 / 100 / 100, and 60 / 40 reads 60 / 100. Once an iteration hands out everything, the
  following ones are fixed at 100 %.
- A generated key is saved through crm-backend's `POST /keys`, so it is evaluated like any
  other.
- The three tours about keys teach a standard key instead of a 70 / 30 split.

### Fixed

- In the key grid, editing a participant's share could change it in another iteration too.
- Saving a key without a change showed an empty message.

- An operation's meter added, removed or deleted left the meter's page, the meters list and
  the map stale: their cache is now dropped with the operation's.
- The member dashboard's energy tile showed an empty link for a meter without a number; it
  shows its EAN. The meters list kept its "incomplete" filter but blanked the select when
  switching to the map.
- The "create a meter" and "update meter data" tours no longer say that the address, the
  meter number or the grid operator is required (text and integrity hashes only).
- Editing an individual shows its guardian from the start, with the box ticked: unticking it
  removes the guardian. It used to show no guardian at all.
- The "social rate" box of an existing member showed unticked when the rate applied, and
  did nothing when clicked.
- "Update" on a meter that already has a planned record let any date be picked, then
  failed with an unhelpful message. The form now says when that record starts and what to
  do to change the configuration before it, offers only the dates the API accepts, and
  starts from the planned record, which the new one follows: it used to start from the
  current one, and so to undo a planned change of holder without asking.
- "Delete permanently" in an operation's meters list asks to confirm, in words; it showed
  a date picker nobody read. It is offered on the rows the API says have not started,
  not by the browser's own date.

- A generation that failed says so, with the reason, when its row is opened. It said
  that the worker might still be running.
- After a change to an operation's territory or visibility, the public map no longer
  shows the old zones for the rest of the session: the cached map is dropped with
  the public operations.
- In the dialog that picks an operation's meters for a key, "Import" clicked before "Select
  all" had its answer returned only the meters ticked until then, and said nothing. Both
  now show a spinner and "Import" waits for the answer; a new date or operation drops it.
  The list no longer follows a late answer of an earlier date, operation, page or filter,
  which could also tick meters of the previous date or operation for the import.
