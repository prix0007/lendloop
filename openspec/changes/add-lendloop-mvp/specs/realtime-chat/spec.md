# Spec Delta

## Purpose

Lets neighbours coordinate in real time: a thread on each loan for arranging pickup and return, a channel per neighbourhood for the community, and direct messages between members. Abuse controls and privacy are built in.

## ADDED Requirements

### Requirement: Conversation types
The system SHALL support three kinds of conversation, each belonging to exactly one neighbourhood:
- **Loan thread:** one per loan. The participants are the loan's owner and borrower.
- **Neighbourhood channel:** one per neighbourhood. Every active member participates.
- **Direct message:** one per unordered pair of active members of the same neighbourhood.

#### Scenario: Loan thread created with the loan
- **WHEN** a borrow request is created
- **THEN** a loan thread exists for it, with the owner and the borrower as participants

#### Scenario: One DM per pair
- **WHEN** member A opens a direct message with member B twice in the same neighbourhood
- **THEN** both refer to the same conversation

### Requirement: Read and post access
Only a conversation's participants SHALL be able to read it or post to it. Neighbourhood admins and platform admins SHALL be able to read loan threads and channels in their scope for moderation. They SHALL NOT be able to read direct messages unless one of the two participants has reported a message in that conversation. All other access SHALL get `NOT_FOUND`.

#### Scenario: Outsider reads a loan thread
- **WHEN** a member who isn't the owner or borrower requests a loan thread's messages
- **THEN** the response is `NOT_FOUND`

#### Scenario: Removed member loses channel access
- **GIVEN** a member removed from the neighbourhood
- **WHEN** they request the channel's messages
- **THEN** the response is `NOT_FOUND`

#### Scenario: Admin cannot read unreported DMs
- **WHEN** a neighbourhood admin requests the messages of a direct conversation that has no reported message
- **THEN** the response is `NOT_FOUND`

### Requirement: Real-time delivery
A posted message SHALL appear for every participant who has the conversation open within 2 seconds, without a page reload.

#### Scenario: Live message
- **GIVEN** A and B both have their loan thread open
- **WHEN** A posts a message
- **THEN** B sees it within 2 seconds without reloading

### Requirement: Message content rules
A message SHALL be plain text of 1–2,000 characters after trimming. The UI SHALL render it as text, never as HTML. Attachments aren't supported. A user SHALL be able to post at most 30 messages per minute; beyond that, posting fails with `RATE_LIMITED`.

#### Scenario: Markup is not rendered
- **WHEN** a user posts `<img src=x onerror=alert(1)>`
- **THEN** it is shown as literal text and no script runs

#### Scenario: Too long
- **WHEN** a user posts 2,001 characters
- **THEN** posting fails with `INVALID_INPUT`

#### Scenario: Flooding
- **WHEN** a user posts a 31st message within one minute
- **THEN** posting fails with `RATE_LIMITED`

### Requirement: Closed loan threads are read-only
When a loan becomes `declined`, `cancelled` or `returned`, its thread SHALL become read-only. Posting to it SHALL fail with `CONFLICT`.

#### Scenario: Post after return
- **GIVEN** a returned loan
- **WHEN** the borrower posts in its thread
- **THEN** posting fails with `CONFLICT`

### Requirement: Unread state
The system SHALL track a last-read position for each participant in each conversation. It SHALL show an unread count per conversation, and a total in the navigation, both updating live.

#### Scenario: Unread badge
- **GIVEN** B has read everything in a DM with A
- **WHEN** A posts two messages
- **THEN** B's navigation shows 2 unread within 2 seconds
- **AND** the count clears when B opens the conversation

### Requirement: Blocking in direct messages
A member SHALL be able to block another member. A block stops new direct messages between the two in both directions. It doesn't affect loan threads or channels.

#### Scenario: Blocked sender
- **GIVEN** B has blocked A
- **WHEN** A posts in their direct conversation
- **THEN** posting fails with `FORBIDDEN` and B receives nothing

### Requirement: Reporting and moderation
A participant SHALL be able to report a message. Neighbourhood admins SHALL see the reported messages in their neighbourhood and be able to hide any message in a loan thread or channel, or a reported direct message. A hidden message shows as "Message removed by a moderator" to everyone. Authors SHALL be able to delete their own messages, which then show as "Message deleted". Every report, hide and delete SHALL be audited.

#### Scenario: Admin hides a channel message
- **WHEN** an admin hides a message in the neighbourhood channel
- **THEN** every participant sees "Message removed by a moderator" in its place, and an audit entry is written

#### Scenario: Report unlocks admin review of a DM
- **WHEN** B reports a message from A in their DM
- **THEN** the admins of that neighbourhood can read that DM conversation and hide the reported message

### Requirement: Chat stays inside the app
Message content SHALL NOT be sent to the automation service or any third party. Neither SHALL presence information or read state. Chat notifications are in-app only.

#### Scenario: No outbound chat data
- **WHEN** a message is posted
- **THEN** no outbound automation event or webhook is emitted for it
