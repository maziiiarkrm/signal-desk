## ADDED Requirements

### Requirement: Existing product sections and navigation destinations remain unchanged

The system MUST preserve all existing application sections, labels, route destinations, and page workflows while restyling their presentation. Visual changes MUST NOT remove or silently replace existing navigation destinations.

#### Scenario: Navigate through existing sections

- **WHEN** a user opens the redesigned application shell
- **THEN** the existing navigation labels and hrefs remain available
- **AND** each item continues to navigate to its existing route

#### Scenario: Open an existing deep-linked page

- **WHEN** a user directly opens an existing trader, wallet, trade, or position URL
- **THEN** the same page and data workflow render inside the redesigned shell

### Requirement: The application uses a consistent dark analytics visual system

The system MUST use a dark graphite application canvas and surfaces, readable off-white primary text, muted secondary text, and a restrained lime accent inspired by the supplied reference. Cards, navigation controls, form controls, and status treatments MUST use consistent rounded shapes and spacing. Existing positive, negative, warning, and unknown data states MUST remain distinguishable.

#### Scenario: Render dashboard and research cards

- **WHEN** a user opens the dashboard or a research section
- **THEN** cards and panels use the shared dark surface, border, typography, and radius tokens
- **AND** data values and meanings are unchanged

#### Scenario: Render positive, negative, and unknown values

- **WHEN** a view shows positive, negative, unavailable, or unknown data
- **THEN** the existing semantic distinctions remain visible
- **AND** unknown/unavailable values are not styled as positive results

### Requirement: The visual shell remains responsive

The system MUST keep every existing navigation destination usable at desktop, tablet, and mobile widths. The layout MUST avoid horizontal page overflow; a constrained navigation row MAY scroll horizontally without hiding links.

#### Scenario: Narrow viewport navigation

- **WHEN** the viewport is too narrow to show the full navigation row
- **THEN** the user can reach every existing navigation link by scrolling the nav row
- **AND** page content remains within the viewport

### Requirement: Controls remain accessible and functional

The system MUST preserve the existing keyboard and pointer behavior of links, forms, buttons, and status controls. Interactive controls MUST retain accessible names and visible keyboard focus. Decorative motion MUST respect the user's reduced-motion preference.

#### Scenario: Keyboard navigation

- **WHEN** a user tabs through the application shell and a page
- **THEN** each existing interactive control remains reachable and has a visible focus indicator

#### Scenario: Reduced motion

- **WHEN** the operating system requests reduced motion
- **THEN** decorative entrance/hover animations are reduced or disabled without hiding content
