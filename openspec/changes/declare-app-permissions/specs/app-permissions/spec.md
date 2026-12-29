# Spec Delta

## Purpose

Tells the user which internet access NightWatch needs and why, and keeps the watch and the settings page usable within that access.

## ADDED Requirements

### Requirement: The app declares the internet access that it needs
The store version SHALL declare each internet domain that the phone code or the settings page loads from. It SHALL declare no other permission.

#### Scenario: Store version
- **WHEN** the Pebble app reads the permissions of the store version
- **THEN** it finds required internet access to `iiif.micr.io` and `nightwatch.linthor.st`, optional internet access to `static.cloudflareinsights.com`, and nothing else

#### Scenario: All domains are allowed
- **WHEN** the user allows all three domains
- **THEN** new paintings, the catalog and the settings page load without another permission request

#### Scenario: User metrics are not allowed
- **WHEN** the user allows the two required domains and denies `static.cloudflareinsights.com`
- **THEN** new paintings, the catalog, the settings page and Save work, and the watch shows no hint

### Requirement: Each permission has a reason
Each declared domain SHALL have a short reason that says what the app does with it. The domains for the paintings, the catalog and the settings page SHALL be marked as required, and the domain for user metrics as optional.

#### Scenario: Install from the store
- **WHEN** the user installs NightWatch in a Pebble app that shows permission reasons
- **THEN** the user sees a separate reason for the paintings, for the painting list and settings page, and for the user metrics

### Requirement: The watch keeps its painting without permission
If a domain is not allowed, the watch SHALL keep the current painting. The app SHALL try again later and SHALL NOT treat a painting as removed because of a missing permission.

#### Scenario: Update from a version without permissions
- **WHEN** the app updates from 1.2.0 and the user has not allowed the domains yet
- **THEN** the watch still shows its current painting and the time

#### Scenario: Pinned painting
- **WHEN** the user pinned a painting and `iiif.micr.io` is not allowed
- **THEN** the painting stays pinned, and the settings page does not report it as unavailable

#### Scenario: Permission given later
- **WHEN** the user allows both domains after a blocked request
- **THEN** a later automatic retry loads the painting without a new install

### Requirement: The watch tells the user to allow internet access
If the Pebble app reports that the user has not answered for a needed domain, the watch SHALL show a short hint on basalt, chalk, emery and gabbro. The hint SHALL show and hide together with the time, and SHALL NOT cover the time.

#### Scenario: No answer yet
- **WHEN** the watchface runs and the user has not answered for one of the domains
- **THEN** the watch shows the hint to allow internet access in the Pebble app

#### Scenario: Hidden time
- **WHEN** the time is hidden until a wrist flick
- **THEN** the hint is hidden too, and a wrist flick shows both

#### Scenario: Timeline peek
- **WHEN** the timeline peek covers part of the screen
- **THEN** the watch shows the time without the hint

#### Scenario: Allowed
- **WHEN** the user allows both domains while the watch shows the hint
- **THEN** the hint goes away within 30 seconds, and a due painting starts to load without a wait for the next retry

#### Scenario: Denied with a painting
- **WHEN** the user denied a domain, no domain waits for an answer, and the phone has a painting
- **THEN** the watch shows no hint

#### Scenario: Denied without a painting
- **WHEN** the user denied a domain and the phone has no painting
- **THEN** the watch shows the hint

#### Scenario: Watch language
- **WHEN** the watch language is Dutch
- **THEN** the hint is in Dutch, and in English for each other language

#### Scenario: The state is not known
- **WHEN** the Pebble app cannot report the state of a permission
- **THEN** the watch shows no hint

### Requirement: Links to other websites open in the browser
If the Pebble app can open web addresses in the browser, the settings page SHALL use that for each link to another website. In all other cases, the links SHALL work as normal links.

#### Scenario: Link in the Pebble app
- **WHEN** the user taps Donate, the museum page, the license or a credits link in a Pebble app that can open web addresses
- **THEN** the Pebble app asks to open that address in the browser, and the settings page stays open with its unsaved changes

#### Scenario: User declines
- **WHEN** the user cancels the question to open the browser
- **THEN** the settings page stays as it was and shows no error

#### Scenario: Normal browser or older Pebble app
- **WHEN** the user taps a link and the page cannot ask the Pebble app to open it
- **THEN** the link behaves as a normal link
