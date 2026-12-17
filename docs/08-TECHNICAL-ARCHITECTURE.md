# Technical Architecture

## 1. Purpose

This document establishes the technical architecture, engineering direction, implementation constraints, and integration principles for the L-PRES Integrated Livestock Management System (ILMS).

The system is intended to support livestock farmers, agricultural value chain participants, extension workers, approved institutional partners, and L-PRES officers through a unified digital platform.

This document defines architectural requirements rather than prescribing every implementation detail.

The implementing agent must inspect the existing repository, understand its architecture, identify reusable components, and make appropriate engineering decisions within the constraints established in this document and the other project documentation.

---

## 2. Architectural Objectives

The system architecture must prioritize:

- Reliability.
- Security.
- Maintainability.
- Data integrity.
- Accessibility.
- Modularity.
- Scalability.
- Institutional interoperability.
- Operational efficiency.
- Low infrastructure and maintenance costs.
- Long-term institutional ownership.

The system must be designed as a practical institutional solution rather than a temporary competition prototype.

Although the initial implementation must support demonstration and validation within the MIC development timeline, architectural decisions must not unnecessarily prevent future institutional adoption.

---

## 3. Existing Codebase

The project must build upon the existing L-PRES repository rather than replacing the entire application without justification.

Repository:

https://github.com/Ramlah22/L-Pres

The existing application provides a starting point for livestock management and contains reusable frontend and backend components.

Before implementation, the agent must:

1. Inspect the complete repository.
2. Understand the existing frontend and backend architecture.
3. Review existing dependencies and configuration.
4. Identify implemented functionality.
5. Identify incomplete and simulated functionality.
6. Review existing database models and migrations.
7. Review authentication and authorization mechanisms.
8. Identify reusable components and services.
9. Identify poultry-specific assumptions that prevent multi-species support.
10. Review existing tests and deployment configurations.
11. Document technical debt and architectural limitations.
12. Establish a working baseline before major refactoring.

Do not assume that existing functionality is complete simply because corresponding screens or components exist.

All existing functionality must be verified against its actual implementation.

---

## 4. Approved Technology Direction

### 4.1 Frontend

Retain the existing Next.js-based frontend architecture unless a significant technical limitation justifies a change.

The frontend technology direction includes:

- Next.js.
- React.
- TypeScript.
- Tailwind CSS.
- Reusable component-based architecture.

The agent must inspect the installed versions and determine appropriate dependency updates.

Do not perform unnecessary framework migrations or dependency upgrades that introduce instability.

The frontend must support:

- Mobile-first layouts.
- Responsive desktop interfaces.
- Accessible forms and navigation.
- Role-specific workspaces.
- Low-bandwidth usage.
- Appropriate loading states.
- Meaningful error handling.
- Progressive enhancement where practical.

The frontend must not become the authoritative source of institutional or livestock data.

### 4.2 Backend

Retain the existing Python and FastAPI backend architecture.

The backend must serve as the authoritative application layer responsible for:

- Authentication and authorization.
- Business logic.
- Data validation.
- Database operations.
- Livestock management.
- Financial record processing.
- Disease reporting.
- Extension workflows.
- Exchange operations.
- Institutional communication.
- Hardware event processing.
- Audit logging.
- External integrations.

The backend must expose well-structured APIs consumed by authorized application clients.

Avoid duplicating business logic across frontend and backend implementations.

### 4.3 Database

Use PostgreSQL as the primary relational database.

Retain and appropriately extend the existing SQLAlchemy and Alembic architecture.

The database must support:

- Relational data integrity.
- Transactional operations.
- Controlled schema evolution.
- Efficient querying.
- Appropriate indexing.
- Historical records.
- Ownership and permission boundaries.
- Auditability.
- Backup and recovery.

All schema changes must be managed through version-controlled migrations.

Do not manually modify production database structures outside the established migration process.

### 4.4 Infrastructure

Retain and improve the existing deployment configuration where appropriate.

Infrastructure decisions must prioritize:

- Affordable operation.
- Straightforward deployment.
- Maintainability.
- Secure configuration.
- Reliable database connectivity.
- Support for future institutional deployment.

Do not introduce paid infrastructure dependencies unnecessarily.

The initial implementation must remain portable and must not depend on a particular hosting provider for core business functionality.

---

## 5. Overall System Architecture

The initial system should follow a modular monolithic architecture.

The system must consist of:

1. A responsive frontend application.
2. A centralized backend application.
3. A relational database.
4. Background processing capabilities where required.
5. A hardware communication and event-processing layer.
6. A notification and communication layer.
7. An external integration layer.

Conceptual architecture:

    Application Users
           |
           v
    Next.js Frontend
           |
           v
    FastAPI Backend
           |
           +-----------------------------+
           |                             |
           v                             v
    Application Modules          Integration Layer
           |                             |
           v                             +-- GPS Devices
    PostgreSQL Database                  +-- Notification Providers
                                         +-- Institutional Systems
                                         +-- Approved External Services

All application workspaces must communicate with the same authoritative backend.

The system must not consist of disconnected applications maintaining independent versions of the same institutional data.

Avoid premature microservice architecture.

Individual modules should remain sufficiently isolated to support future extraction into independent services if operational requirements justify it.

---

## 6. Application Workspaces

The application must support five interconnected workspaces.

### 6.1 Livestock Farmer Workspace

The primary farmer-facing application.

It must support:

- Livestock registration and management.
- Individual and group-based animal records.
- Production and financial records.
- Health reporting.
- Disease alerts.
- Livestock tracking.
- Feed and manure exchange.
- Institutional market access.
- Extension support.
- Communication with authorized participants.

The interface must prioritize simplicity and accessibility.

### 6.2 Crop Farmer Workspace

A lightweight workspace focused on agricultural resource exchange.

It must support:

- Agricultural by-product listings.
- Feed availability.
- Manure requests.
- Communication with livestock farmers.
- Exchange status management.

This workspace must not become a comprehensive crop farm management application.

### 6.3 Institutional Market Partner Workspace

A lightweight workspace for approved commodity marketing institutions and other authorized market partners.

PLACOM is an identified potential institutional partner.

The workspace must support:

- Viewing eligible livestock availability.
- Communicating with livestock farmers.
- Expressing interest in available livestock.
- Updating relevant engagement statuses.
- Managing the partner profile.

The workspace must complement existing institutional operations rather than replace internal partner management systems.

### 6.4 Extension Worker Workspace

A dedicated operational workspace supporting:

- Assigned farmers.
- Field visits.
- Farmer assistance.
- Health and support cases.
- Advisory delivery.
- Case follow-up.
- Communication.
- Relevant field data collection.

Extension workers must only access information permitted by their institutional assignments and authorization.

### 6.5 L-PRES Administrative Workspace

A centralized institutional operations workspace.

It must support:

- Farmer and livestock oversight.
- Disease surveillance.
- Extension coordination.
- Communication management.
- Livestock security oversight.
- Agricultural exchange monitoring.
- Market linkage oversight.
- Institutional reporting.
- User and permission management.

Administrative capabilities must be permission-based.

Do not provide every institutional officer with unrestricted access to all system functionality.

---

## 7. Backend Domain Architecture

The backend must be organized into coherent business domains.

The exact folder structure and implementation patterns must be determined after inspecting the repository.

The following domains must be represented logically.

### 7.1 Identity and Access Management

Responsible for:

- User registration.
- Authentication.
- Account management.
- User profiles.
- Institutional roles.
- Permission enforcement.
- Account activation and suspension.
- Session management.

Authentication and authorization must be centralized rather than independently implemented by individual modules.

### 7.2 Farmer and Farm Management

Responsible for:

- Farmer profiles.
- Farm registration.
- Farm locations.
- Farm ownership.
- Farm activities.
- Supported livestock species.
- Farmer institutional relationships.

The architecture must support farmers managing multiple livestock species and, where required, multiple farms.

### 7.3 Livestock Registry

Responsible for:

- Individual animal registration.
- Group-based livestock registration.
- Livestock identities.
- Ownership information.
- Animal status.
- Population changes.
- Births and acquisitions.
- Sales and transfers.
- Deaths and losses.
- Identification history.

The registry must provide the authoritative livestock inventory.

Other modules must not independently maintain conflicting livestock population values.

### 7.4 Farm Record Management

Responsible for:

- Feeding records.
- Health records.
- Vaccination records.
- Medication records.
- Breeding records.
- Production records.
- Mortality records.
- Sales records.
- Expense records.
- Other supported farm activities.

Record types must be appropriate to the livestock species and activity.

The system must support adding new record types without requiring a complete redesign.

### 7.5 Financial Records

Responsible for:

- Farm income.
- Farm expenses.
- Livestock-related transactions.
- Financial summaries.
- Cash flow information.
- Historical financial records.

The financial module must distinguish between:

- Recorded transaction value.
- Amount received.
- Outstanding payment.
- Actual income.
- Actual expenses.

The system must not represent recorded farm income as a bank balance.

It must not present simplified income and expense summaries as formal accounting or audited profitability reports.

### 7.6 Disease Surveillance and Health Reporting

Responsible for:

- Farmer-submitted health reports.
- Report classification.
- Risk identification.
- Case assignment.
- Veterinary or authorized officer verification.
- Disease case monitoring.
- Geographic relevance.
- Disease alerts.
- Case follow-up and resolution.

Health reports and suspected disease cases must remain distinct from professionally verified disease information.

The backend must support structured disease surveillance without presenting unverified reports as confirmed outbreaks.

### 7.7 Digital Extension Services

Responsible for:

- Farmer support requests.
- Extension worker assignments.
- Field visits.
- Approved advisories.
- Case management.
- Follow-up activities.
- Relevant farmer education.
- Referral coordination.
- Service delivery monitoring.

This module must enhance and complement existing L-PRES digital extension services.

It must not assume that existing extension services are absent.

### 7.8 Agricultural Exchange

Responsible for connecting crop and livestock farmers through the exchange of agricultural resources.

Supported resources must include:

- Suitable crop residues.
- Agricultural by-products.
- Livestock feed materials.
- Properly processed manure.
- Other approved resources.

The module must support:

- Resource listings.
- Availability.
- Quantities and units.
- Resource descriptions.
- Location information.
- Contact and communication.
- Interest and request management.
- Exchange status tracking.

The module must support resource exchange without implementing payment processing or escrow.

Listings must not imply that every agricultural by-product is automatically suitable for animal consumption.

Appropriate quality and safety information must be supported.

### 7.9 Institutional Market Linkages

Responsible for facilitating connections between livestock farmers and approved commodity marketing institutions.

The architecture must support PLACOM and other authorized institutional partners.

Capabilities must include:

- Livestock availability.
- Farmer-authorized visibility.
- Partner discovery.
- Expressions of interest.
- Communication.
- Engagement status tracking.

The system must not introduce an independent direct-to-consumer livestock marketplace within the initial scope.

It must complement existing commodity marketing institutions.

### 7.10 Livestock Security and Traceability

Responsible for:

- Digital livestock identification.
- Hardware device associations.
- GPS tracking.
- Movement history.
- Location information.
- Security alerts.
- Unauthorized movement reporting.
- Missing livestock incidents.
- Ownership verification.
- Relevant authorized institutional follow-up.

The system must support GPS-enabled livestock tracking as a first-version capability.

Other identification and monitoring technologies may be supported according to hardware capabilities and approved implementation requirements.

### 7.11 Communication and Notifications

Responsible for:

- Farmer communication.
- Extension communication.
- Institutional announcements.
- Targeted advisories.
- Disease alerts.
- Security alerts.
- Partner communication.
- Notification preferences.
- Delivery status.

Communication services must support the operational needs of multiple application domains without duplicating messaging infrastructure.

### 7.12 Institutional Reporting

Responsible for:

- Aggregated livestock information.
- Farmer participation.
- Disease surveillance summaries.
- Extension activities.
- Market linkage activity.
- Agricultural exchange activity.
- Livestock security incidents.
- Relevant operational indicators.

Reporting must respect institutional permissions and data privacy requirements.

Reports must distinguish between actual operational data, test data, and simulated demonstration data.

---

## 8. Shared Data Architecture

The system must operate through shared and consistent data structures.

A livestock farmer's records must not exist as unrelated copies across different modules.

For example:

- Livestock registration must update the authoritative inventory.
- A recorded birth must update the relevant livestock population.
- A completed sale must update relevant inventory and financial records.
- A death must update livestock status and applicable population values.
- A missing animal must retain its ownership and historical information.
- A health report must become available to authorized institutional personnel.
- A GPS device event must be associated with the correct livestock identity.
- An agricultural exchange request must retain the relevant participant and resource relationships.

Cross-module operations must preserve data consistency.

Where an operation affects multiple database records, appropriate transaction boundaries must be used.

Do not rely on separate client-side updates to maintain consistency between dependent records.

The backend must determine and enforce the correct business outcome.

---

## 9. Multi-Species Livestock Architecture

The existing application's poultry-specific assumptions must be reviewed and refactored where necessary.

The system must support multiple livestock species without requiring separate applications for each species.

The architecture must support both:

- Individual animal management.
- Group-based livestock management.

For example:

- Cattle may be managed individually.
- Poultry may be managed in groups.
- Sheep and goats may be managed individually or in groups where appropriate.

Species-specific attributes and record requirements must be supported through controlled and extensible data structures.

Avoid creating independent and duplicated management systems for every species.

The livestock architecture must support:

- Species-specific characteristics.
- Different identification methods.
- Different production activities.
- Different health records.
- Different breeding requirements.
- Different measurement units.
- Different management practices.

The system must allow an individual animal to be identified from an existing group without incorrectly increasing the total livestock population.

Livestock population changes must remain consistent with the applicable registration and record history.

---

## 10. Business Logic Placement

Business logic must reside primarily within the backend application.

The frontend may perform basic validation and provide immediate user feedback, but backend validation remains authoritative.

The backend must enforce:

- Ownership rules.
- Permission boundaries.
- Valid state transitions.
- Inventory consistency.
- Financial record consistency.
- Valid device associations.
- Report classification.
- Institutional access restrictions.
- Exchange and engagement rules.

Avoid embedding critical business rules exclusively inside:

- React components.
- Frontend state stores.
- Browser storage.
- Form handlers.
- UI-specific utility functions.

Business rules must be reusable across current and future application clients.

The same record-management service should remain reusable when future input methods, such as voice-assisted record creation, are introduced.

---

## 11. API Architecture

The FastAPI backend must expose consistent, documented APIs.

The API architecture must support:

- Appropriate resource naming.
- Consistent request and response structures.
- Server-side validation.
- Authentication.
- Permission enforcement.
- Pagination.
- Filtering.
- Searching.
- Meaningful error responses.
- Appropriate HTTP status codes.
- API versioning where necessary.

Use FastAPI's OpenAPI capabilities as the authoritative machine-readable API specification.

Do not manually maintain an API specification that contradicts the implemented backend.

The frontend must consume the actual backend contracts.

Avoid:

- Undocumented endpoints.
- Inconsistent response structures.
- Unvalidated payloads.
- Exposing internal database models unnecessarily.
- Direct frontend access to privileged database operations.
- Business logic embedded in API route handlers when reusable services are appropriate.

The detailed API documentation must be generated and maintained from the actual implementation.

---

## 12. GPS and Hardware Architecture

GPS-enabled livestock tracking is a required first-version capability.

The hardware architecture must accommodate the tracking device being developed or selected by the hardware team.

The software must remain sufficiently independent of a specific hardware protocol to accommodate future device changes.

The hardware team and software team must establish a clear integration contract covering:

- Device identification.
- Device authentication.
- Device registration.
- Device pairing.
- Communication protocol.
- Telemetry payload structure.
- GPS coordinate format.
- Event timestamps.
- Reporting intervals.
- Battery information where supported.
- Connectivity status.
- Device health information.
- Error conditions.

The final hardware specifications must be documented separately once confirmed.

### 12.1 Device Registration

Every supported device must have a unique system identity.

The system must support associating a device with an authorized livestock record.

Device registration must prevent:

- Unauthorized pairing.
- Duplicate active associations where unsupported.
- Association with another farmer's livestock without authorization.
- Unauthorized reassignment.
- Unauthenticated telemetry submission.

Device association history must be retained.

### 12.2 Telemetry Processing

The backend must support receiving and processing actual device telemetry.

The hardware communication layer must:

- Authenticate the submitting device.
- Validate the incoming payload.
- Identify the associated livestock.
- Validate location and timestamp information.
- Handle duplicate events appropriately.
- Handle delayed and out-of-order events.
- Store relevant telemetry.
- Update the latest known device state.
- Trigger applicable security workflows.

The ingestion mechanism must be selected according to the actual hardware capabilities.

HTTP-based ingestion, MQTT, or another suitable communication mechanism may be used where justified.

Do not introduce an unnecessary communication protocol simply because it is commonly associated with IoT systems.

### 12.3 GPS Tracking Interface

The authorized tracking interface must support:

- Latest known livestock location.
- Location timestamp.
- Location history.
- Device status.
- Movement information.
- Relevant security alerts.
- Location accuracy where available.
- Battery information where available.
- Connectivity information where available.

Mapping functionality must use an appropriate mapping provider and respect its usage requirements.

The system must distinguish between:

- Current reported location.
- Last known location.
- Stale location information.
- Unavailable location.
- Device connectivity loss.

A previously reported GPS location must not be presented as a confirmed live location.

### 12.4 Security Monitoring

The tracking architecture should support configurable security rules where compatible with the hardware and operating environment.

These may include:

- Unexpected movement.
- Geofence violations.
- Device disconnection.
- Device tampering where detectable.
- Unauthorized movement events.
- Other supported security conditions.

Security alerts must not automatically classify every unusual movement as livestock theft.

Users and authorized officers must be able to review and appropriately classify reported incidents.

### 12.5 Hardware Limitations

The software must accurately represent the capabilities of the connected hardware.

Do not claim:

- Guaranteed livestock recovery.
- Continuous tracking when connectivity is unavailable.
- Precise positioning beyond actual device accuracy.
- Tamper detection when the device does not support it.
- Successful alert delivery without delivery evidence.

GPS tracking is part of the approved scope, but its reporting frequency, accuracy, connectivity requirements, and additional capabilities must reflect the actual hardware implementation.

---

## 13. External Integration Architecture

External integrations must be implemented through controlled integration boundaries.

Potential institutional integrations include:

- Existing L-PRES digital extension services.
- Existing L-PRES management information systems.
- PLACOM.
- National Animal Identification and Traceability System.
- National Animal Disease Information System.
- Other approved agricultural information services.

External services must not be assumed to provide public or accessible APIs.

Before implementing a live integration, establish:

1. Institutional authorization.
2. Available integration documentation.
3. Authentication requirements.
4. Data-sharing permissions.
5. Supported operations.
6. Reliability and operational limitations.
7. Data ownership responsibilities.
8. Failure-handling requirements.

The system must remain functional when an external integration is unavailable.

Where necessary, use clearly labeled demonstration adapters or approved manual workflows.

A demonstration adapter must never be presented as a completed live institutional integration.

---

## 14. PLACOM Integration Approach

PLACOM already represents an established commodity marketing institution relevant to the proposed market linkage model.

The system must seek to complement its operations rather than create an unnecessary competing marketing structure.

The initial architecture must support an approved institutional partner workspace capable of:

- Accessing farmer-authorized livestock availability.
- Discovering relevant livestock listings.
- Communicating with farmers.
- Expressing interest.
- Recording relevant engagement statuses.

The partner workspace must be usable independently of a direct external API integration.

If PLACOM provides an authorized integration interface in the future, the integration layer should accommodate it without requiring a complete redesign.

Do not assume that PLACOM has approved participation, provided API access, or confirmed every proposed livestock marketing workflow.

---

## 15. Notification Architecture

The system must use a shared notification service.

Application modules must be able to generate relevant notification events without independently implementing delivery infrastructure.

Supported notification categories must include:

- Disease alerts.
- Health report updates.
- Extension advisories.
- Support request updates.
- Livestock security alerts.
- Agricultural exchange updates.
- Market engagement updates.
- Institutional announcements.
- Communication notifications.

In-app notifications must provide a reliable baseline communication channel.

Additional channels may include:

- SMS.
- Email.
- Web push notifications.
- Other approved communication services.

Additional channels must depend on availability, affordability, user preferences, and institutional approval.

Notification processing must distinguish between:

- Created.
- Queued.
- Sent.
- Delivered where verifiable.
- Failed.
- Read where applicable.

The system must not assume that creating a notification guarantees that the recipient received it.

---

## 16. Real-Time and Background Processing

Use real-time functionality only where it provides operational value.

Relevant use cases may include:

- GPS location updates.
- Security alerts.
- Messaging.
- Notification updates.
- Institutional monitoring.

The agent must select appropriate mechanisms based on actual requirements.

Potential approaches include:

- Periodic polling.
- Server-sent events.
- WebSockets.
- Background jobs.
- Event queues.

Do not introduce complex real-time infrastructure without a clear requirement.

Background processing may be used for:

- Notification delivery.
- Telemetry processing.
- Report generation.
- Scheduled checks.
- External integration synchronization.
- Other operations unsuitable for synchronous requests.

Critical background operations must support appropriate error handling, retry mechanisms, and duplicate-operation protection.

Do not rely on temporary application memory for critical events that must survive server restarts.

---

## 17. Accessibility and Connectivity

The system must account for varying levels of internet connectivity, device capability, and digital literacy.

The application must prioritize:

- Mobile-first interaction.
- Lightweight pages.
- Efficient API responses.
- Clear navigation.
- Minimal unnecessary data transfer.
- Appropriate image optimization.
- Accessible typography.
- Clear forms and instructions.
- Recoverable errors.
- Simple user journeys.

The architecture should support localization.

English and Hausa are initial localization priorities, subject to user validation.

Avoid hardcoding user-facing text in ways that make future localization unnecessarily difficult.

Where practical, the application should support temporary connection interruptions without losing unsaved user input.

Full offline synchronization is not automatically required for the first version.

Any offline capability must have a clearly defined synchronization and conflict-resolution strategy.

Do not silently report successful record submission when data has not reached the authoritative backend.

---

## 18. Frontend State Management

Frontend state management must distinguish between:

- Server data.
- Temporary interface state.
- Form state.
- Authentication state.
- Cached data.
- Unsaved user input.

The frontend must retrieve authoritative operational data from the backend.

Browser storage may be used for appropriate non-sensitive purposes, such as:

- Interface preferences.
- Temporary drafts.
- Selected filters.
- Non-sensitive application settings.

Browser storage must not serve as the primary database for:

- Livestock records.
- Farmer records.
- Financial records.
- Health reports.
- Institutional data.
- Device telemetry.
- Security incidents.
- Exchange transactions.

Existing simulated workflows that depend on local storage must be replaced with actual backend-backed functionality.

---

## 19. Database Design Principles

The detailed database schema must be established after reviewing the existing models and finalized product requirements.

The database architecture must follow these principles:

- Clearly defined entity relationships.
- Appropriate primary and foreign keys.
- Consistent data types.
- Database-level constraints where appropriate.
- Controlled status values.
- Appropriate timestamps.
- Efficient indexes.
- Transactional consistency.
- Historical traceability.
- Secure ownership boundaries.
- Controlled deletion policies.

Avoid unnecessary duplication of authoritative data.

Use derived values, controlled aggregations, or carefully maintained summaries where appropriate.

Financial amounts must use appropriate fixed-precision representations rather than floating-point arithmetic.

GPS telemetry storage and indexing must account for expected event volume.

Geospatial database extensions may be introduced where justified by actual querying requirements.

Do not introduce unnecessary database extensions without evaluating operational requirements and hosting compatibility.

The actual database schema and entity relationships must be documented separately.

---

## 20. Data Lifecycle

The system must define appropriate data lifecycle behavior for each domain.

Operational records may require:

- Creation.
- Modification.
- Status changes.
- Archiving.
- Correction.
- Controlled deletion.
- Historical review.

Deleting a record must not silently corrupt dependent records or historical information.

For example:

- Removing a livestock device association must not erase historical tracking information automatically.
- Marking an animal as missing must not remove its identity or ownership history.
- Correcting a financial record must preserve appropriate audit information.
- Resolving a disease report must not erase its reporting and verification history.
- Deactivating an institutional account must prevent further access without unnecessarily destroying historical actions.

Retention and deletion requirements must follow the applicable security, privacy, and institutional policies.

---

## 21. File and Media Management

Where the system supports uploaded files, images, or attachments, file management must be centralized.

Potential uploaded content includes:

- Livestock photographs.
- Supporting health report images.
- Agricultural exchange photographs.
- Relevant institutional documents.
- Supporting incident evidence.

Files must be stored through an appropriate storage mechanism.

The database should retain relevant file metadata and authorized relationships rather than unnecessarily storing large binary files.

File uploads must support:

- File type validation.
- Size restrictions.
- Authorization.
- Secure storage.
- Appropriate access controls.
- Controlled deletion.
- Malware protection where practical.

Sensitive attachments must not be exposed through unrestricted public URLs.

Storage provider selection must prioritize affordability, security, and operational maintainability.

---

## 22. Security Architecture

Security must be enforced throughout the system architecture rather than added after functionality is completed.

Core requirements include:

- Secure authentication.
- Server-side authorization.
- Role-based and resource-based access control.
- Secure communication.
- Input validation.
- Protected sensitive information.
- Secure credential handling.
- Device authentication.
- Audit logging.
- Controlled institutional access.
- Protection against unauthorized data exposure.

Frontend route protection alone is insufficient.

Every protected backend operation must independently enforce the appropriate authorization requirements.

Detailed security and privacy requirements are defined in:

docs/14-SECURITY-AND-PRIVACY.md

---

## 23. Observability and Error Handling

The application must provide sufficient visibility into operational behavior.

Relevant observability requirements include:

- Structured application logs.
- Meaningful error reporting.
- Request tracing where practical.
- API health monitoring.
- Database connectivity monitoring.
- Hardware ingestion monitoring.
- Failed notification monitoring.
- Integration failure reporting.

Logs must not expose:

- Passwords.
- Authentication tokens.
- Device credentials.
- Private API keys.
- Unnecessary personal information.
- Sensitive livestock location information.

Users must receive clear and appropriate error messages.

Detailed internal errors must remain restricted to authorized operational personnel.

Avoid silently suppressing failures.

---

## 24. Testing Architecture

Testing must be integrated into the development process.

The system must support:

- Unit testing.
- Backend integration testing.
- API testing.
- Database migration testing.
- Authorization testing.
- Frontend workflow testing.
- End-to-end testing.
- Hardware communication testing.
- Data consistency testing.

Critical workflows must receive appropriate test coverage.

Examples include:

- Farmer registration.
- Livestock registration.
- Individual and group inventory management.
- Recording births, sales, deaths, and acquisitions.
- Financial record updates.
- Disease reporting and verification.
- Targeted alert delivery.
- Extension case management.
- Agricultural exchange.
- Institutional market engagement.
- GPS device registration.
- GPS telemetry processing.
- Livestock tracking.
- Security incident reporting.
- Institutional permission enforcement.

Hardware-dependent tests must distinguish simulated device events from actual device communication.

Passing simulated telemetry tests does not establish that physical GPS hardware integration has been successfully verified.

The detailed testing strategy and test matrix must be maintained separately.

---

## 25. Deployment Environments

Approved deployment direction: Vercel frontend, Render FastAPI backend, Neon PostgreSQL, Neon Object Storage, and GitHub Actions. Neon Realtime remains conditional on security and technical suitability. Render holds database credentials as backend-only environment variables; Vercel uses the authorized HTTPS API origin, never a database credential. See [Neon infrastructure and deployment](18-NEON-INFRASTRUCTURE.md).

Maintain clear separation between:

- Local development.
- Testing.
- Demonstration or staging.
- Production.

Each environment must use appropriate configuration and credentials.

Demonstration environments must use fictional, generated, or approved non-sensitive data.

Do not use sensitive production records for unrestricted demonstrations.

The deployment architecture must support:

- Repeatable builds.
- Environment-based configuration.
- Database migrations.
- Secure secrets management.
- Health checks.
- Backup procedures.
- Recovery procedures.
- Controlled application updates.

Do not introduce infrastructure complexity beyond what the current project requires.

Production deployment must not be treated as automatically authorized by successful prototype completion.

---

## 26. Refactoring Strategy

Refactoring must be intentional and incremental.

The agent must preserve functional and reusable parts of the existing application.

The preferred sequence is:

1. Inspect and establish the existing application baseline.
2. Identify architectural limitations and incomplete functionality.
3. Establish shared authentication and authorization foundations.
4. Refactor livestock data structures for multi-species support.
5. Replace simulated workflows with backend-backed functionality.
6. Consolidate shared business logic.
7. Implement interconnected operational modules.
8. Integrate GPS hardware and telemetry workflows.
9. Implement approved external integration boundaries.
10. Validate data integrity, security, and user workflows.
11. Update technical documentation.
12. Remove obsolete functionality after replacement is verified.

Avoid destructive rewrites without a documented technical justification.

Existing components must not be removed solely because a different implementation is preferred.

The agent must identify the impact of architectural changes before modifying shared components or database structures.

Existing records must be preserved or migrated appropriately where applicable.

---

## 27. Architectural Decisions Prohibited

The following decisions are prohibited unless the project requirements are explicitly revised:

- Replacing the entire codebase without technical justification.
- Creating disconnected databases for individual workspaces.
- Using browser local storage as the authoritative operational database.
- Implementing critical business logic exclusively on the frontend.
- Introducing unnecessary microservices.
- Introducing unnecessary paid infrastructure dependencies.
- Hardcoding operational or institutional data.
- Hardcoding credentials or private API keys.
- Bypassing backend authorization.
- Exposing sensitive farmer or livestock information publicly.
- Treating every institutional officer as an unrestricted administrator.
- Creating a comprehensive crop farm management system.
- Creating a comprehensive veterinary practice management system.
- Introducing payment processing or escrow.
- Introducing an independent consumer-facing livestock marketplace.
- Implementing unapproved live institutional integrations.
- Duplicating existing L-PRES services without justification.
- Presenting simulated hardware events as verified physical device events.
- Presenting stale GPS coordinates as current live locations.
- Introducing AI-generated veterinary diagnoses as confirmed medical information.
- Implementing voice-assisted record keeping within the initial version.
- Claiming functionality is complete solely because its interface exists.

---

## 28. Deferred Capabilities

The architecture must allow future expansion without requiring immediate implementation of every possible capability.

Potential future capabilities include:

- Voice-assisted farm record creation.
- AI-assisted extension guidance based on approved knowledge sources.
- Additional institutional integrations.
- Expanded offline synchronization.
- Additional communication channels.
- Advanced livestock analytics.
- Additional livestock identification technologies.
- Expanded hardware monitoring capabilities.
- Additional approved institutional reporting tools.

Deferred capabilities must not interfere with the completion of the finalized first-version scope.

The agent must avoid implementing future capabilities prematurely.

---

## 29. Technical Documentation Responsibilities

The implementing agent must create and maintain implementation-specific documentation based on the actual codebase.

Required generated documentation includes:

- Database schema and entity relationships.
- API documentation.
- Hardware integration specifications.
- Testing strategy and test matrix.
- Implementation status.
- Architectural decision records.
- Deployment and handover documentation.

These documents must reflect actual implementation rather than speculative architecture.

Whenever an architectural decision materially changes the approved engineering direction, the decision must be documented with:

- The problem being addressed.
- Available alternatives.
- The selected approach.
- The technical justification.
- Relevant trade-offs.
- Security implications.
- Implementation impact.

Do not silently introduce major architectural changes.

---

## 30. Architecture Acceptance Criteria

The technical architecture is considered successfully implemented when:

- The application operates through a shared backend and authoritative database.
- Existing reusable functionality has been appropriately preserved.
- Multiple livestock species are supported.
- Individual and group livestock management are supported.
- Operational records maintain consistent inventory and financial information.
- All five workspaces communicate through controlled application interfaces.
- Disease reporting and institutional verification workflows are functional.
- Existing digital extension services are complemented through defined workflows.
- Agricultural feed and manure exchange functionality is operational.
- Institutional market linkage functionality is operational.
- GPS-enabled livestock tracking works with supported physical hardware.
- Device communication and telemetry processing are authenticated.
- Notifications and communication workflows operate through shared services.
- Institutional permissions are enforced by the backend.
- Sensitive information is protected.
- Database migrations are reproducible.
- Critical workflows are tested.
- External integration limitations are accurately documented.
- Demonstration data is clearly distinguished from real operational data.
- Technical documentation reflects the implemented system.
- The system can be deployed and maintained without unnecessary infrastructure complexity.

---

## 31. Final Engineering Principle

The L-PRES Integrated Livestock Management System must be developed as one coherent institutional platform.

Every technical decision must contribute to reliable livestock management, stronger institutional coordination, improved agricultural value chain participation, effective disease surveillance, or livestock security.

The implementing agent must prioritize correctness, maintainability, security, usability, and practical institutional value over unnecessary technical complexity.

The objective is not simply to create screens that demonstrate an idea.

The objective is to establish a functional, interconnected, and technically sound foundation that L-PRES can evaluate, adopt, and extend.