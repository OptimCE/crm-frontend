# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to
[Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added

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

### Fixed

- After a change to an operation's territory or visibility, the public map no longer
  shows the old zones for the rest of the session: the cached map is dropped with
  the public operations.
