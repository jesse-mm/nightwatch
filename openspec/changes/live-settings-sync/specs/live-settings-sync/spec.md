# Spec Delta

## Purpose

Lets the user see changes from the open settings page on the watch right away, and then keep them with Save or go back to the saved state with Cancel.

## ADDED Requirements

### Requirement: The watch follows the settings page
While the settings page is open and live messages are available, the watch SHALL show the settings, look and painting that the page shows, on basalt, chalk, emery and gabbro.

#### Scenario: Time or date setting
- **WHEN** the user changes a time or date setting
- **THEN** the watch applies the new setting without a tap on Save

#### Scenario: Color or frame
- **WHEN** the user changes the colors, the dither or the frame
- **THEN** the watch shows the painting with the new look without a tap on Save

#### Scenario: Crop, zoom or position
- **WHEN** the user changes the crop, zoom or position
- **THEN** the watch shows the new crop of the same painting without a tap on Save

#### Scenario: New painting
- **WHEN** the user picks another painting and it stays on the page for half a second
- **THEN** the watch shows that painting without a tap on Save

#### Scenario: Undo on the page
- **WHEN** the user taps Undo after picking another painting
- **THEN** the watch shows the earlier painting with the look that it had

### Requirement: Only the latest change is sent
The system SHALL group quick changes and send only the latest version to the watch.

#### Scenario: Dragging a slider
- **WHEN** the user drags a color slider without a pause of half a second
- **THEN** the phone starts no painting transfer until half a second after the last change

#### Scenario: Browsing quickly
- **WHEN** the user picks several paintings with less than half a second between them
- **THEN** the phone downloads only the last one

#### Scenario: Change during a download
- **WHEN** the user picks more paintings while the phone downloads one
- **THEN** the phone runs no second download at the same time
- **AND** the watch does not get the outdated painting
- **AND** the phone continues with the latest pick

### Requirement: Changes are a draft until Save
The phone MUST NOT change the saved settings, the saved looks, the saved painting or the paintings sent ahead before the user taps Save.

#### Scenario: Draft is not stored
- **WHEN** the user changes a setting and the phone code restarts before Save
- **THEN** the phone loads the settings that were saved before the change

#### Scenario: Paintings sent ahead
- **WHEN** the user changes the frame without a tap on Save
- **THEN** the paintings stored on the watch for later periods stay the same

#### Scenario: Restored backup
- **WHEN** the user restores a backup on the page and then taps Cancel
- **THEN** the settings and the saved looks are the same as before the restore

### Requirement: Save keeps the draft
When the user taps Save, the system SHALL store what the page shows as the new saved state and close the page.

#### Scenario: Save a look
- **WHEN** the user changes the frame and taps Save
- **THEN** the page closes and the watch keeps the new frame
- **AND** the painting has this look when it is hung again

#### Scenario: Save a painting that is on the watch
- **WHEN** the phone already has the crop of the previewed painting and the user taps Save
- **THEN** the phone stores that painting without another download

#### Scenario: Save before the transfer is ready
- **WHEN** the user taps Save while the painting is still on its way
- **THEN** the page closes and the watch shows the saved painting when the transfer is ready

### Requirement: Cancel restores the saved state
When the user taps Cancel, the system SHALL close the page and restore the settings, look and painting that were saved before the page opened.

#### Scenario: Cancel after changes
- **WHEN** the user picks another painting, changes the time size and taps Cancel
- **THEN** the page closes
- **AND** the watch shows the saved painting with its saved look and the saved time size

#### Scenario: Cancel without internet
- **WHEN** the phone has a saved painting and no internet, and the user taps Cancel
- **THEN** the phone restores the saved painting without a download

#### Scenario: Cancel during a transfer
- **WHEN** the user taps Cancel while a draft painting is on its way
- **THEN** the phone stops that transfer and sends the saved painting

#### Scenario: Cancel without changes
- **WHEN** the user changes nothing and taps Cancel
- **THEN** the page closes and the phone sends no painting to the watch

### Requirement: Leaving the page counts as Cancel
If the page closes or stops without Save, the system SHALL restore the saved state within 30 seconds while the phone code runs and the watch is connected.

#### Scenario: Back arrow
- **WHEN** the user changes the frame and leaves with the back arrow of the phone app
- **THEN** the watch shows the saved frame again

#### Scenario: Phone locked and opened again
- **WHEN** the phone restored the saved state because the page was in the background, and the user returns to the page
- **THEN** the page still has the changes and the watch shows them again

#### Scenario: Watch away during the restore
- **WHEN** the watch is not connected when the draft ends
- **THEN** the watch gets the saved state when it connects again

### Requirement: Rotation waits for the draft
While a draft is active, the phone SHALL NOT replace the painting on the watch because a new rotation period starts.

#### Scenario: Midnight with the page open
- **WHEN** a new period starts while a draft is active
- **THEN** the phone does not hang the new painting until the draft ends

#### Scenario: Cancel after midnight
- **WHEN** a new period started during the draft and the user taps Cancel
- **THEN** the watch gets the painting that is due for the current period

### Requirement: The page shows the sync status
While live messages are available, the page SHALL show if the watch is up to date, waits for data, or cannot be reached, in English and Dutch.

#### Scenario: No changes
- **WHEN** the user changed nothing since the page opened
- **THEN** the page shows no sync status

#### Scenario: In view
- **WHEN** the user made a change and scrolls to another part of the page
- **THEN** the preview that is in view, large or small, shows the sync status

#### Scenario: Transfer
- **WHEN** the user makes a change, until the watch has it
- **THEN** the page shows "Syncing"
- **AND** the page shows "Synced" after the last message is delivered

#### Scenario: Watch not reachable
- **WHEN** the phone cannot deliver a change to the watch
- **THEN** the page says that the watch is not reachable
- **AND** Save and Cancel still work

#### Scenario: Painting not available
- **WHEN** the phone cannot download the picked painting
- **THEN** the page shows an error and the watch keeps the painting that it shows

### Requirement: Older phone apps keep working
If the phone app or the installed watchface has no live messages, the page SHALL keep the changes on the page until the user taps Save.

#### Scenario: Save without live messages
- **WHEN** live messages are not available and the user taps Save
- **THEN** the phone stores and applies the changes as before this feature

#### Scenario: Cancel without live messages
- **WHEN** live messages are not available and the user taps Cancel
- **THEN** the page closes and nothing changes on the watch

#### Scenario: Honest text
- **WHEN** live messages are not available
- **THEN** the page does not say that the watch shows changes live
