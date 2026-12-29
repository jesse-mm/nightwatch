# Spec Delta

## Purpose

Describes how a painting gets from the phone to the watch: complete, unchanged, and with as little Bluetooth data as practical.

## ADDED Requirements

### Requirement: The painting arrives unchanged
The watch SHALL show exactly the pixels that the phone rendered, on basalt, chalk, emery and gabbro.

#### Scenario: Same pixels on every platform
- **WHEN** the phone sends a painting in packed form
- **THEN** every pixel on the watch has the color that the phone rendered

#### Scenario: Unusual paintings
- **WHEN** a painting has only one color, or uses all 64 colors
- **THEN** the watch shows it without a wrong pixel

### Requirement: A transfer uses less Bluetooth data
The phone MUST send a painting in packed form if the watch can unpack it and the packed form is smaller.

#### Scenario: Featured painting
- **WHEN** the phone sends Featured paintings with the default colors
- **THEN** the pixel data is on average at most half of the size of the bitmap

#### Scenario: Packing does not help
- **WHEN** the packed form of a painting is not smaller than the bitmap
- **THEN** the phone sends the bitmap as it is

### Requirement: The painting dissolves in
The watch SHALL show the pixels of a new painting while they arrive, spread over the whole screen.

#### Scenario: During a transfer
- **WHEN** half of the messages of a new painting arrived
- **THEN** the new pixels are spread over the whole screen
- **AND** the other pixels still show the earlier painting

### Requirement: A damaged or incomplete transfer is not a finished painting
The watch MUST NOT report a painting as shown or stored if pixels are missing or if a message cannot be unpacked.

#### Scenario: Message that cannot be unpacked
- **WHEN** a message contains data that does not match its pixel count
- **THEN** the watch ignores that message and writes no pixel outside the painting
- **AND** the watch does not report the painting as complete

#### Scenario: Message sent again
- **WHEN** the phone sends the same message a second time
- **THEN** the painting on the watch is correct

### Requirement: Paintings sent ahead are packed too
The phone MUST send the paintings for later periods in packed form under the same conditions, and the watch SHALL store them so that it can show them without the phone.

#### Scenario: New period without the phone
- **WHEN** a new period begins while the phone is away
- **THEN** the watch shows the painting that it received in packed form
- **AND** every pixel is correct

### Requirement: Phone and watch agree on the form
The phone MUST use the packed form only if the watch reported that it can unpack it.

#### Scenario: Watch without packing
- **WHEN** the watch does not report that it can unpack paintings
- **THEN** the phone sends the bitmap as in earlier versions
- **AND** the watch shows the painting
