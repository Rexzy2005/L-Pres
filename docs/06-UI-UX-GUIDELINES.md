
# L-PRES ILMS — UI/UX Guidelines and Design System

## 1. Design Objective

Design a professional, trustworthy and exceptionally simple livestock management experience.

The application must be accessible to farmers with varying levels of digital literacy, while remaining useful to extension workers and institutional administrators.

The user interface should communicate confidence, clarity and functionality without unnecessary visual complexity.

The application is an institutional agricultural product, not a commercial startup landing page.

## 2. Fundamental Design Principles

### 2.1 Simplicity

Every screen should have a clear purpose.

Users should immediately understand:

- Where they are.
- What information matters.
- What action they can perform.
- What happened after performing an action.

Remove unnecessary interface elements that do not improve understanding or task completion.

### 2.2 Minimal Text

Use the shortest understandable interface text.

Avoid long explanatory paragraphs inside dashboards, cards, forms and navigation.

Use progressive disclosure for information that is not immediately necessary.

### 2.3 Mobile First

Design the farmer-facing experience for mobile devices first.

Desktop layouts should expand the same information structure rather than introduce an entirely different experience.

### 2.4 Familiar Language

Use language that farmers understand naturally.

Do not expose technical implementation terminology.

### 2.5 Progressive Disclosure

Do not request every possible piece of information at once.

Collect the information required for the current task.

Allow additional information to be entered later.

### 2.6 Consistency

Buttons, forms, navigation, icons, spacing, typography and feedback must behave consistently throughout the platform.

### 2.7 Accessibility

The application must remain understandable without relying exclusively on icons, color, animation or technical knowledge.

### 2.8 Functional Design

Every interactive element must perform its advertised action.

Avoid decorative controls, dead buttons and empty functionality disguised as finished features.

## 3. Visual Identity

### 3.1 Design Direction

The intended visual identity is:

- Clean.
- Minimalistic.
- Institutional.
- Modern.
- Trustworthy.
- Agricultural.
- Professional.
- Accessible.

The product should feel purpose-built rather than generated from a generic dashboard template.

### 3.2 Provisional Color Palette

The following palette is the recommended starting point, subject to existing L-PRES branding requirements.

| Token | Color | Usage |
|---|---|---|
| Primary | #21583B | Primary actions and active states |
| Primary Hover | #18462E | Interactive hover states |
| Primary Light | #EAF1E7 | Subtle supporting surfaces |
| Background | #FAFAF7 | Main application background |
| Surface | #FFFFFF | Cards, forms and panels |
| Text Primary | #202A24 | Main text |
| Text Secondary | #59665E | Supporting text |
| Supporting surface | #E9F0DF | Tonal grouping without rules or borders |
| Success | #24734A | Successful operational states |
| Warning | #946200 | Attention and warning states |
| Danger | #B42318 | Errors and critical alerts |
| Information | #245B8F | Informational states |

The final implementation must verify contrast for actual foreground and background combinations.

Use semantic design tokens rather than hardcoding colors repeatedly throughout components.

### 3.3 Color Usage

Green should establish institutional identity and indicate primary actions.

Do not make every component green.

Use neutral backgrounds and restrained accent colors.

Reserve red for errors, urgent health concerns and security incidents.

Use warning colors only when attention is genuinely required.

Status information must include readable text or recognizable icons rather than relying on color alone.

### 3.4 Branding

Remove obsolete Jari branding from active application surfaces.

Use the provisional L-PRES ILMS identity until official institutional branding is approved.

Do not invent an official L-PRES logo or present an unapproved visual identity as officially adopted.

## 4. Typography

Use a clean, readable sans-serif font.

Prefer the existing suitable application font or a lightweight alternative rather than introducing unnecessary font dependencies.

Recommended hierarchy:

| Element | Suggested Size |
|---|---|
| Page heading | 22–28 px |
| Section heading | 16–20 px |
| Primary body text | 15–16 px |
| Form labels | 14–16 px |
| Supporting text | 13–14 px |
| Navigation labels | 12–14 px |
| Important numerical values | 24–32 px |

Avoid extremely small interface text.

Important text must remain readable on low-cost mobile devices.

Use consistent font weights.

Do not use excessive bold text, uppercase labels or decorative typography.

## 5. Spacing and Layout

Use a consistent spacing system based on multiples of four or eight pixels.

Recommended spacing values:

- 4 px for closely related elements.
- 8 px for compact internal spacing.
- 12 px for ordinary component spacing.
- 16 px for page padding and card content.
- 24 px for separating sections.
- 32 px for major layout separation.

Use sufficient whitespace to establish hierarchy.

**Standing site rule (30 December 2026):** Separate public pages, account forms and signed-in workspaces with spacing, typography and background tones. Do not draw resting borders, divider lines, inset rings or one-pixel shadows. Preserve visible keyboard focus, native control states, icons and meaningful map or chart lines. Do not use em dashes in interface copy, labels, generated content or missing-value placeholders. Preserve text entered by users.

Do not crowd the farmer dashboard with numerous small cards.

Use restrained corner radii appropriate to the component.

Avoid oversized rounded containers and unnecessary pill-shaped elements.

Shadows should be subtle and used only when they improve visual separation.

## 6. Responsive Layout

### 6.1 Mobile

The primary farmer experience must work on common narrow smartphone screens.

Requirements:

- Single-column forms where appropriate.
- Compact and readable dashboard summaries.
- Large primary action buttons.
- Bottom navigation.
- Horizontal scrolling only where unavoidable.
- No horizontal overflow of the main page.
- No essential action hidden behind hover interactions.

### 6.2 Tablet

Use additional available width for efficient layouts without making the interface unnecessarily dense.

### 6.3 Desktop

Use a clear sidebar and appropriately constrained content width.

Do not stretch forms across the entire screen.

Institutional dashboards may use larger tables and denser information layouts.

### 6.4 Responsive Testing

Test essential pages at narrow mobile, standard mobile, tablet and desktop widths.

Verify:

- No clipped content.
- No overlapping navigation.
- No inaccessible actions.
- No horizontal page overflow.
- Readable typography.
- Proper keyboard and touch interaction.

## 7. Navigation

### 7.1 Livestock Farmer Mobile Navigation

Use five bottom navigation destinations:

1. Home.
2. Livestock.
3. Records.
4. Exchange.
5. More.

Tracking must have a prominent shortcut on Home and remain accessible through More.

Support, Reports and Settings are accessible through the appropriate secondary navigation.

Messages and notifications should be available through the application header.

### 7.2 Livestock Farmer Desktop Navigation

Primary sidebar items:

- Home.
- My Livestock.
- Records.
- Tracking.
- Exchange.
- Support.

Secondary access:

- Messages.
- Notifications.
- Reports.
- Settings.

Avoid deeply nested navigation trees.

### 7.3 Crop Farmer Navigation

- Exchange.
- Listings.
- Requests.
- Messages.

Profile and settings remain accessible through a simple account menu.

Do not display livestock management navigation.

### 7.4 Market Partner Navigation

- Available Livestock.
- Messages.
- Profile.

Do not introduce unnecessary analytical or operational dashboards.

### 7.5 Extension Worker Navigation

- Home.
- Farmers.
- Cases.
- Field Activities.
- Messages.

The exact presentation may adapt to available screen width.

### 7.6 Administrative Navigation

Administrative navigation may expose:

- Overview.
- Farmers.
- Livestock.
- Animal Health.
- Extension Services.
- Agricultural Exchange.
- Market Linkages.
- Livestock Security.
- Communications.
- Reports.
- Administration.

Only authorized modules should be displayed.

## 8. Farmer Dashboard Design

The farmer dashboard should contain only information necessary for daily farm management.

### 8.1 Recommended Information Order

1. Important or urgent alerts.
2. Farmer greeting and farm identity.
3. Livestock overview.
4. Quick actions.
5. Recorded income and expenses.
6. Tracking summary where applicable.
7. Upcoming activities.
8. Recent relevant activity.

Urgent alerts may take precedence over normal dashboard content.

### 8.2 Livestock Overview

Display the farmer's registered livestock by species.

Each species card should contain:

- Recognizable species icon or appropriate image.
- Species name.
- Current population.
- Clear navigation affordance.

Do not display species irrelevant to the farmer's actual setup unless they are adding another species.

### 8.3 Quick Actions

Prioritize:

- Add Record.
- Add Animal.
- Report Illness.
- Find Feed.
- Track Animal.

Actions should use recognizable icons and short labels.

### 8.4 Financial Summary

Display:

- Income.
- Expenses.
- Difference between recorded income and expenses.
- Relevant date period.

Use readable numerical formatting.

Do not imply that a calculated summary is the farmer's bank balance.

### 8.5 Dashboard Restrictions

Avoid:

- Numerous decorative charts.
- Repeated statistical cards.
- Large promotional banners.
- Long product explanations.
- Unnecessary welcome animations.
- Irrelevant widgets.
- Fictional operational statistics.
- Excessive empty spaces.
- Decorative imagery that increases loading time.

## 9. Onboarding Experience

### 9.1 Registration

Use a simple, focused registration screen.

Display only necessary account fields.

Avoid long legal or marketing content in the primary registration interface, while still providing required privacy and terms information.

### 9.2 Participation Selection

Use clear options:

- I rear livestock.
- I grow crops.

Provide short supporting descriptions only where necessary.

### 9.3 Multi-Species Selection

Use selectable cards or checkboxes with recognizable livestock imagery or icons.

Examples:

- Cattle.
- Goats.
- Sheep.
- Poultry.
- Pigs.
- Rabbits.
- Other.

Multiple selection must be obvious.

Selected and unselected states must remain distinguishable without color alone.

### 9.4 Progressive Setup

Do not overload onboarding with animal registration forms.

Collect basic farm information first.

Allow the farmer to enter operational livestock details later.

## 10. Livestock Interface

### 10.1 Species Page

A species page should provide:

- Species name.
- Current count.
- Relevant animal groups.
- Individually registered animals.
- Search or filtering where useful.
- Add Livestock action.

### 10.2 Registration Interface

Use simple options:

- One animal.
- Group of animals.

Avoid exposing internal database terminology.

Display the minimum required fields first.

Optional details may appear under an expandable Additional Details section.

### 10.3 Animal Profile

The primary profile should contain:

- Name or identification.
- Species.
- Relevant status.
- Important known information.
- Add Record action.
- Track Animal action where applicable.
- Recent history.

Do not fill unknown fields with fictional values.

### 10.4 Group Profile

The group profile should display:

- Group name.
- Current population.
- Individually identified animals where applicable.
- Relevant activities.
- Simple record creation actions.

The relationship between identified animals and group totals must be understandable.

## 11. Record-Keeping Experience

### 11.1 Universal Record Action

The application must have a prominent Add Record action.

Use recognizable activity categories rather than technical accounting terminology.

### 11.2 Record Category Selection

Suggested interface labels:

- Feeding.
- Feed Purchase.
- Expense.
- Income.
- Sale.
- Purchase.
- Vaccination.
- Illness.
- Treatment.
- Birth.
- Production.
- Weight.
- Animal Loss.
- Movement.

Use species-appropriate terminology when relevant.

### 11.3 Dynamic Forms

After selecting a record type, display only relevant fields.

Example feeding form:

- Which animals?
- Feed type.
- Quantity.
- Date.
- Notes, optional.
- Save Record.

Example expense form:

- What did you pay for?
- Amount.
- Date.
- Notes, optional.
- Save Record.

### 11.4 Input Behavior

- Prefill known context.
- Use appropriate mobile keyboard types.
- Default dates where appropriate.
- Use clear units.
- Place related fields together.
- Clearly identify optional fields.
- Preserve entered information when validation fails.

### 11.5 Completion Feedback

Use short confirmation messages.

Examples:

- Record saved.
- Animal added.
- Feed purchase recorded.
- Report submitted.

Do not show long technical success messages.

Do not show success until the backend confirms the operation.

## 12. Forms and Controls

### 12.1 Labels

Every input must have a clear label.

Do not rely on placeholder text as the only field description.

### 12.2 Required Fields

Clearly identify required information.

Do not mark optional fields as required without a business reason.

### 12.3 Validation

Place validation messages near the relevant field.

Example:

Use "Enter a quantity greater than zero."

Avoid "Validation error: invalid numeric parameter."

### 12.4 Primary Actions

Use one clearly dominant primary action per form.

Examples:

- Continue.
- Save Record.
- Add Animal.
- Submit Report.
- Connect Device.
- Publish Listing.

### 12.5 Secondary Actions

Secondary actions should remain visually subordinate.

Examples:

- Cancel.
- Back.
- Edit.
- View Details.

### 12.6 Destructive Actions

Use appropriate confirmation for significant actions such as:

- Suspending an account.
- Removing a device association.
- Recording permanent livestock loss.
- Cancelling an important operation.

Explain the actual consequence clearly.

Do not use confirmation dialogs unnecessarily for routine activities.

## 13. Tracking Interface

### 13.1 Overview

The tracking interface should present:

- Connected devices.
- Monitored animals or locations.
- Important security alerts.
- Latest update times.
- Device health.
- Supported location or movement information.

### 13.2 Location Maps

Maps must be displayed only when location-capable hardware or valid location data is available.

Use clear markers and timestamps.

Avoid suggesting a device is reporting live when its data is stale.

### 13.3 Gate and Boundary Events

For gate-based hardware, use clear movement event descriptions.

Examples:

- Entered monitored gate.
- Left monitored gate.
- Movement detected.
- Last detected at Gate A.

Do not display invented GPS positions.

### 13.4 Device States

Use understandable status labels:

- Connected.
- Awaiting first update.
- Last update 10 minutes ago.
- Location unavailable.
- Device offline.
- Low battery.
- Movement alert.

Do not label an animal as safe solely because no alert was received.

### 13.5 Device Setup

Use simple instructions:

1. Scan or enter device code.
2. Select animal or location.
3. Confirm connection.
4. View device status.

Technical protocol details should remain hidden from farmers.

## 14. Agricultural Exchange Interface

### 14.1 Design Direction

Use simple, practical resource listings.

Listing cards should prioritize:

- Resource name.
- Available quantity.
- Unit.
- Price or negotiable status.
- General location.
- Availability.
- Contact or Request action.

Images are optional and should be optimized.

### 14.2 Feed and Manure Separation

Make it immediately clear whether a listing represents:

- Animal feed.
- Agricultural by-products.
- Processed manure.

Do not mix unrelated commercial products into the exchange.

### 14.3 Farmer Communication

Listing details should provide a direct path to contextual messaging.

Do not force participants through unnecessary checkout steps.

### 14.4 Livestock Sale Availability

Use a distinct Sell Livestock entry point.

Explain simply that published livestock availability is visible to approved market partners.

Do not present it as an automatic sale.

## 15. Market Partner Interface

The market partner homepage should primarily display available livestock.

Cards or lists should show:

- Species.
- Quantity.
- General location.
- Relevant availability information.
- Farmer or farm identity permitted for the workflow.
- Contact Farmer action.

Provide useful search and filtering.

Do not introduce complicated charts, partner financial management or commodity management functionality.

## 16. Extension Worker Interface

Prioritize:

- Assigned farmers.
- Requests requiring attention.
- Field activities.
- Communication.
- Case follow-up.

Extension workers should be able to quickly find a farmer and perform an authorized assistance activity.

Make it clear when an action is being recorded on behalf of another person.

## 17. Administrative Interface

Administrative screens may have greater information density than farmer-facing screens.

Use:

- Clear module navigation.
- Searchable records.
- Appropriate tables.
- Date and geographic filters.
- Meaningful operational indicators.
- Permission-sensitive actions.
- Clear report exports.

Charts should be used only where they improve institutional decision-making.

Administrative data must be derived from actual records.

Avoid vanity statistics and decorative analytics.

## 18. Messaging and Notifications

### 18.1 Messaging

Use a familiar conversation interface.

Include:

- Participant identity.
- Relevant activity context.
- Messages.
- Timestamps.
- Message input.
- Appropriate attachments where supported.

Do not display unverified delivery or read indicators.

### 18.2 Notifications

Display notifications by relevance and urgency.

Each notification should contain:

- Short title.
- Necessary supporting information.
- Time.
- Relevant status.
- Direct navigation to the associated activity.

### 18.3 Urgent Information

Urgent disease or security alerts should be prominent but not unnecessarily alarming.

Distinguish reported concerns, confirmed information and device-generated events.

## 19. Loading, Empty and Error States

### 19.1 Loading

Use lightweight loading indicators or skeletons.

Avoid blocking the entire application when only one section is loading.

Prevent duplicate submission during pending requests.

### 19.2 Empty States

Provide a clear explanation and relevant next action.

Examples:

"No livestock yet. Add your first animal or group."

"No devices connected. Connect a tracking device."

"No available feed listings in this area."

Do not fill empty screens with fabricated data.

### 19.3 Error States

Use understandable messages.

Examples:

"Unable to save your record. Please try again."

"Connection unavailable. Your record has not been saved yet."

"You do not have access to this information."

Do not expose stack traces, database errors or internal service details.

### 19.4 Offline States

Clearly distinguish:

- Connected.
- Offline.
- Saving.
- Saved on this device.
- Awaiting synchronization.
- Saved to the server.
- Synchronization failed.

Only display states supported by implemented functionality.

## 20. Accessibility Requirements

- Use readable text.
- Maintain appropriate text contrast.
- Provide clear focus indicators.
- Support keyboard navigation.
- Use semantic HTML.
- Provide accessible form labels.
- Provide accessible button names.
- Avoid color-only status indicators.
- Support reasonable text enlargement.
- Use touch targets of at least approximately 44 by 44 CSS pixels where practical.
- Respect reduced-motion preferences.
- Provide useful alternative text for informative images.
- Keep reading and interaction order logical.

Critical activities must be accessible without relying on precise gestures.

## 21. Language and Terminology

Use simple, consistent labels.

| Avoid | Prefer |
|---|---|
| Livestock asset registration | Add Animal |
| Livestock inventory reconciliation | Update Livestock Count |
| Telemetry configuration | Connect Device |
| Epidemiological surveillance | Disease Alerts |
| Commodity market integration | Sell Livestock |
| Resource procurement | Find Feed |
| Veterinary incident submission | Report Illness |
| Financial transaction management | Income and Expenses |
| Institutional correspondence | Messages |
| Agricultural intervention request | Request Help |
| Authentication credentials | Password |
| Device provisioning | Connect Tracker |
| Livestock mortality entry | Record Animal Death |

Prepare the interface for English and Hausa localization.

Store translations separately from components.

Avoid concatenating translated sentence fragments.

Use reviewed local-language translations for important health and safety information.

## 22. Formatting

### Currency

Display Nigerian naira using consistent locale-aware formatting.

Examples:

- ₦5,000
- ₦125,000

### Quantities

Always include appropriate units.

Examples:

- 20 kg
- 5 bags
- 10 litres
- 12 cattle

### Dates

Use understandable local date formatting.

Examples:

- 15 Dec 2026
- Today
- Yesterday

Display exact dates where relative dates may cause confusion.

### Device Information

Display update timestamps alongside important tracking information.

## 23. Icons and Images

Use one consistent icon library.

Icons should support understanding rather than replace all labels.

Avoid inconsistent icon styles.

Use real photographs, not illustrative artwork, throughout the site. Use livestock imagery only when it improves identification or navigation.

The homepage hero rotates through the six original full-bleed background photographs in order: livestock, records, communication, tracking, reporting and outbreak. Keep text and controls legible on every photo. Omit slide numbers, counters and decorative lines.

Provide keyboard-accessible Previous, Next, direct selection by topic and Pause/Play controls with visible focus and accessible names. Indicate the selected topic. Start paused for reduced motion. Stop rotation when keyboard focus enters the slideshow or a user manually selects a slide. Resume only on explicit Play.

Use photographs for the market hero and categories. Label each public listing photo as a category example in grid, list and detail views. Do not display seller images.

Do not use decorative stock photography throughout operational dashboards.

Use optimized images and suitable fallbacks.

## 24. Animation

Animations should be subtle and purposeful.

Acceptable uses include:

- Short transitions.
- Dialog appearance.
- Navigation feedback.
- Loading indicators.
- Expandable sections.

Avoid:

- Long entrance animations.
- Excessive page transitions.
- Decorative motion on routine dashboards.
- Motion that delays important information.
- Animation that interferes with form completion.

## 25. Reusable Component System

Establish consistent reusable components for:

- Buttons.
- Inputs.
- Select controls.
- Checkboxes.
- Radio controls.
- Date inputs.
- Dialogs.
- Bottom sheets.
- Cards.
- Status labels.
- Navigation.
- Tabs.
- Tables.
- List items.
- Empty states.
- Loading states.
- Error messages.
- Notifications.
- Activity timelines.
- Livestock selection.
- Resource listing cards.
- Conversation interfaces.

Use existing suitable components where possible.

Do not create duplicate components that implement the same visual and behavioral patterns.

## 26. Prohibited Design Patterns

Do not introduce:

- Generic startup landing page aesthetics inside the dashboard.
- Excessive gradients.
- Excessive glassmorphism.
- Oversized decorative cards.
- Unnecessary border radius.
- Numerous unrelated dashboard widgets.
- Repeated explanatory text.
- Technical terminology visible to ordinary farmers.
- Unnecessary multi-step forms.
- Fake controls.
- Broken navigation.
- Unresponsive tables.
- Fictional metrics.
- Inconsistent button styles.
- Unsupported feature indicators.
- Artificially generated content presented as institutional information.

## 27. UI Acceptance Checklist

A screen is acceptable when:

- Its purpose is immediately understandable.
- The primary action is obvious.
- Necessary information is easy to locate.
- Text is concise and readable.
- Mobile and desktop layouts work correctly.
- Relevant loading and error states exist.
- Empty states are meaningful.
- All controls function.
- Data reflects actual backend information.
- Permissions are respected.
- Accessibility requirements are considered.
- The visual language remains consistent with the product.

The application should feel sophisticated underneath and simple on the surface.