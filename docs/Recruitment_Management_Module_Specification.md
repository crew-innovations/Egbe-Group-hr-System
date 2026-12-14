# Recruitment Request, Candidate Introduction & Placement Management Module

## 1. Module Purpose

This module manages the complete recruitment service process, from the moment a client requests an employee until a candidate is interviewed, selected, hired, and the agency receives its recruitment fee.

The module must support:

- Client requests for one or more employees.
- Vacancy creation and approval by the agency.
- Candidate applications and CV collection.
- Candidate screening and shortlisting.
- Anonymous candidate profiles and redacted CVs for clients.
- Interview scheduling for online and physical interviews.
- Interview attendance, feedback, selection, and hiring confirmation.
- Recruitment fee calculation, invoices, payments, advance payments, and refunds.
- A clear record of every client, candidate, vacancy, introduction, interview, and payment.
- Controls that help protect the agency's candidate relationships and recruitment fees.

This module should be developed as a separate, well-organised part of the existing project. First inspect the completed project's architecture, authentication, roles, design system, database conventions, and existing finance functionality. Reuse existing components and services wherever possible. Do not rebuild or damage completed modules.

---

## 2. Main Users and Permissions

### 2.1 Super Admin / Admin

The admin manages the complete recruitment operation.

Admin permissions:

- View and manage all client requests.
- Approve, reject, or request changes to a client request.
- Create and publish vacancies for clients.
- Assign vacancies to recruitment staff.
- View all candidate information, including original CVs and contact details.
- Review and approve candidate profiles before sharing.
- Control which candidate information is visible to each client.
- Schedule and manage interviews.
- Record interview attendance and feedback.
- Record candidate selection and joining confirmation.
- Set recruitment fees and payment terms.
- Enable or disable the advance payment option for specific clients or requests.
- Set the advance percentage, normally 50%, where permitted.
- Approve refunds according to the configured refund policy.
- Generate invoices and record payments.
- View complete activity logs and reports.

Only authorised admins should be able to change payment terms, approve refunds, reveal candidate contact details, or mark a placement as completed.

### 2.2 Recruitment Staff

Recruitment staff handle candidate sourcing and coordination.

Permissions may include:

- View assigned vacancies and client requirements.
- Add candidates and upload CVs.
- Update candidate screening details.
- Prepare anonymous profiles.
- Submit candidates for admin approval.
- Coordinate interviews.
- Record interview feedback and follow-ups.

Recruitment staff should not be able to change agreed fees, payment terms, or refund decisions unless an admin grants that permission.

### 2.3 Client

Clients use their portal to request employees and review candidates.

Client permissions:

- Submit a new employee request.
- View their own requests and vacancies.
- Review anonymous candidate profiles.
- View redacted CVs.
- Shortlist or reject candidates.
- Request interviews.
- Provide interview feedback.
- Confirm candidate selection.
- View invoices, payment status, and refund status.
- View the terms agreed for their recruitment request.

Clients must never be able to view another client's requests, candidates, CVs, invoices, or records.

### 2.4 Candidate

Candidates may be managed internally by agency staff. If a candidate portal is included, candidates can:

- Submit personal details and a CV.
- Apply for an available vacancy.
- Update their contact information and CV.
- View interview requests and confirm availability.
- Receive interview details.
- View their application status where appropriate.

Candidate access must be limited to their own information.

---

## 3. Complete Process Overview

The overall workflow is:

1. Client submits an employee request.
2. Agency reviews and approves the request.
3. Agency creates and publishes a vacancy.
4. Candidates are sourced or apply for the vacancy.
5. Recruitment staff screen candidates.
6. Agency prepares anonymous profiles and redacted CVs.
7. Admin approves the profiles for client sharing.
8. Client reviews profiles and shortlists candidates.
9. Client requests interviews.
10. Agency coordinates online or physical interviews.
11. Interview attendance and feedback are recorded.
12. Client selects a candidate or requests more candidates.
13. Agency confirms the hiring and joining details.
14. System calculates the agreed recruitment fee.
15. Client pays the remaining amount or full fee, depending on the agreed payment plan.
16. Placement is closed and all records remain available for reporting and future reference.

A request may go through multiple candidate submissions and interviews before a successful placement.

---

## 4. Client Employee Request

### 4.1 Create a Request

The client should have a **Request an Employee** option in their portal.

The request form should collect:

| Field | Description |
|---|---|
| Request title | Short name for the hiring requirement |
| Job title | Position the client wants to fill |
| Department | Department or team |
| Number of employees | Number of people required |
| Job location | City, country, or remote |
| Employment type | Full-time, part-time, contract, temporary |
| Experience required | Required years or level of experience |
| Education | Required qualification |
| Skills | Required technical and professional skills |
| Job responsibilities | Main duties of the role |
| Salary range | Expected salary or budget |
| Working hours | Shift or working schedule |
| Required joining date | Expected joining date |
| Job description | Detailed vacancy description |
| Additional requirements | Other conditions or preferences |
| Priority | Normal, urgent, or high priority |

The client can save a request as a draft or submit it.

### 4.2 Request Statuses

- Draft
- Submitted
- Under Review
- Changes Requested
- Approved
- Rejected
- Vacancy Published
- Sourcing in Progress
- Candidates Submitted
- Interviews in Progress
- Candidate Selected
- Placement in Progress
- Completed
- Cancelled
- On Hold

The system should maintain a status history with the user, date, time, and any notes for every status change.

### 4.3 Admin Review

When a client submits a request:

1. The system notifies the admin.
2. Admin opens the request and checks the job requirements.
3. Admin may approve it, reject it, or request changes.
4. If changes are requested, the client receives the reason and can update the request.
5. Once approved, the request becomes ready for vacancy creation.

The admin should be able to add internal notes that are not visible to the client.

---

## 5. Vacancy Creation and Publishing

After approving a client request, the agency creates a vacancy linked to that request.

### 5.1 Vacancy Details

The vacancy should include:

- Vacancy title and reference number.
- Linked client and client request.
- Job description and responsibilities.
- Required skills and qualifications.
- Experience level.
- Salary range, where approved for publication.
- Job location and employment type.
- Number of openings.
- Application deadline.
- Vacancy visibility.
- Vacancy status.

### 5.2 Vacancy Visibility

The admin should choose where a vacancy is published:

- Internal only, visible to agency recruitment staff.
- Candidate portal, visible to registered candidates.
- Public careers page, if the existing project supports one.
- External job boards, only if integrations are added later.

Do not publish client-sensitive information unless the client and admin have approved it. The public vacancy may show the job description without displaying the client's name.

### 5.3 Vacancy Statuses

- Draft
- Pending Approval
- Published
- Paused
- Closed
- Cancelled
- Filled

The admin can pause or close a vacancy at any time. Closing a vacancy should stop new applications but must not delete existing candidate records.

---

## 6. Candidate Collection and Management

Candidates can be received through:

- Applications submitted through the vacancy.
- CVs uploaded by recruitment staff.
- Candidates sourced directly by the agency.
- Existing candidates already stored in the system.

### 6.1 Candidate Information

The internal candidate record may include:

- Candidate full name.
- Email address.
- Phone number.
- WhatsApp number, if provided.
- Current location.
- Education.
- Work experience.
- Skills.
- Current or expected salary.
- Notice period.
- Availability.
- Employment history.
- Original CV.
- Portfolio or professional profile links.
- Source of candidate.
- Internal recruiter notes.
- Consent and data-processing records, where required.

Candidate personal information must be accessible only to authorised staff.

### 6.2 Candidate Screening

Recruitment staff review each candidate against the vacancy requirements.

Record:

- Required skills matched.
- Experience matched.
- Education matched.
- Salary compatibility.
- Location compatibility.
- Availability.
- Recruiter assessment.
- Screening result.
- Reason for rejection, if applicable.

Candidate screening statuses:

- New
- Under Review
- Contacted
- Screening Scheduled
- Screened
- Shortlisted Internally
- Not Suitable
- Approved for Client
- Shared with Client
- Client Shortlisted
- Interview Scheduled
- Interviewed
- Selected
- Not Selected
- Withdrawn
- Hired
- Joined

A candidate should be linked to a specific vacancy and client submission. The same candidate may be considered for more than one vacancy, but each submission must have its own history and permissions.

---

## 7. Anonymous Candidate Profiles and CV Protection

This is a critical part of the module.

The client must initially receive candidate information without being able to identify or directly contact the candidate.

### 7.1 Anonymous Profile

When recruitment staff submit a candidate for client review, the system creates a separate anonymous profile.

Example:

**Candidate Profile: CAND-1042**

- Experience: 4 years
- Education: Bachelor's degree in Computer Science
- Skills: React, Node.js, TypeScript, REST APIs
- Previous industries: Software and technology
- Location: Lahore, Pakistan
- Availability: 30 days
- Expected salary: PKR 180,000
- Recruiter summary: Suitable for the role, with relevant full-stack development experience.

Do not show:

- Candidate's full name.
- Personal email.
- Phone number.
- WhatsApp number.
- Home address.
- Photograph, if it can identify the candidate.
- LinkedIn, portfolio, GitHub, or other personal profile links.
- Current employer or previous employer names where they could identify the person.
- References and referee contact details.
- Original CV filename if it contains the candidate's name.
- Any other direct identifying information.

Use a generated reference such as CAND-1042 instead of the candidate's name.

### 7.2 Redacted CV Generation

Never send the original CV directly to the client.

The system must generate a separate client-safe CV from the original document.

The redaction process should:

1. Read the original CV using an appropriate document-processing method.
2. Remove or replace the candidate's name.
3. Remove phone numbers and email addresses.
4. Remove home address and personal contact details.
5. Remove profile photographs.
6. Remove LinkedIn, portfolio, GitHub, and other identifying links.
7. Remove references and referee contact details.
8. Review employer names and other details that may reveal identity.
9. Replace the original filename with a generated filename, such as `CAND-1042-Profile.pdf`.
10. Save the redacted file separately from the original CV.
11. Allow authorised staff to preview the redacted file before sharing.

The redacted CV should preserve useful professional information, including:

- Professional summary.
- Skills.
- Education.
- Relevant work experience.
- Responsibilities.
- Achievements.
- Certifications.
- Projects, provided they do not reveal identifying information.

### 7.3 Important Redaction Requirement

Do not rely only on hiding text visually or placing black boxes over a PDF. The underlying text must also be removed so it cannot be copied, selected, searched, or recovered from the shared document.

Use a proper document-processing approach. If automated redaction cannot confidently identify a sensitive field, flag the CV for manual review. Do not share it until an authorised staff member approves it.

The system should store:

- Original CV, private to authorised staff.
- Redacted CV, available to the approved client.
- Redaction status.
- Redaction date.
- Staff member who approved it.
- Version history.

### 7.4 Profile Approval and Sharing

Before a profile is visible to a client:

1. Recruitment staff prepare the anonymous profile.
2. System generates the redacted CV.
3. Staff preview the profile and redacted CV.
4. Admin or an authorised reviewer approves the submission.
5. The system shares it with the relevant client only.
6. The client receives a notification.

The client should only see candidates submitted against its own request.

### 7.5 Secure Sharing Controls

- Store original and redacted CVs in private storage.
- Use authenticated access or short-lived signed links.
- Do not expose permanent public file URLs.
- Check the client's permission on every file request.
- Add a client-specific watermark to shared CVs, such as `Confidential, Client ABC, CAND-1042`.
- Record who viewed or downloaded each profile and when.
- Allow admins to revoke access when appropriate.
- Do not allow a client to access the original CV through a guessed file URL or API request.

Watermarks and access logs help establish accountability. They cannot guarantee that a client will not copy or manually share information.

---

## 8. Client Candidate Review

The client portal should have a **Submitted Candidates** section for each request or vacancy.

Each candidate should appear using the anonymous reference.

The client can:

- View the anonymous profile.
- View or download the redacted CV.
- Shortlist the candidate.
- Reject the candidate.
- Request an interview.
- Add feedback or comments.
- Ask the agency for more information.

The client must not be able to edit the candidate's original details.

### 8.1 Client Review Statuses

- Awaiting Review
- Viewed
- Shortlisted
- Rejected
- Interview Requested
- Interview Scheduled
- Interview Completed
- Selected
- Not Selected

The system should record the date and time of every client action.

If a client rejects a candidate, it should be able to select a reason or add a comment. The agency can use this feedback to improve future submissions.

### 8.2 Requesting More Candidates

If the client rejects all submitted candidates or wants more options:

1. Client selects **Request More Candidates**.
2. Client may add feedback about the profiles.
3. Agency receives a notification.
4. Recruitment staff continue sourcing.
5. New candidates are screened and submitted through the same anonymous process.

The original candidates and their history must remain recorded.

---

## 9. Client Agreement and Fee Protection

Before the agency shares candidate-identifying information or arranges an introduction that reveals the candidate's identity, the client must accept the applicable recruitment terms.

The agreement should be linked to the client and, where necessary, to the individual vacancy or request.

### 9.1 Agreement Information

The agreement should define:

- Client and agency details.
- Vacancy or request reference.
- Recruitment service being provided.
- Agreed recruitment fee or fee calculation method.
- When the fee becomes payable.
- Whether an advance payment is required.
- Whether the advance is refundable and under which conditions.
- The agreed interview and selection process.
- Candidate confidentiality requirements.
- Non-circumvention terms.
- Protection period for candidates introduced by the agency.
- What happens if the client hires an introduced candidate later.
- Cancellation and dispute handling.
- Any replacement or guarantee terms, if offered.

The admin should be able to upload an agreement or use an approved agreement template. The system should record the agreement version, acceptance date, accepting user, and relevant audit information.

Do not treat a simple checkbox as a substitute for a legally valid agreement or electronic-signature process where one is required.

### 9.2 Non-Circumvention

The agreement should explain that candidates introduced by the agency are protected under the agreed terms and that the client must not bypass the agency to avoid an agreed recruitment fee.

The system should maintain evidence of:

- Candidate submission to the client.
- Candidate reference.
- Date and time of submission.
- Client user who accessed the profile.
- Interview requests and confirmations.
- Client feedback.
- Selection and hiring confirmation.
- Agreement acceptance.

The agreement wording and protection period must be reviewed by a qualified lawyer for the applicable jurisdiction.

---

## 10. Interview Management

After the client shortlists a candidate, the client can request an interview.

### 10.1 Interview Request

The client submits:

- Candidate reference.
- Preferred interview date.
- Preferred time.
- Time zone.
- Interview type: Online or Physical.
- Interview location or meeting link, if known.
- Interviewer name and designation.
- Interview instructions.
- Additional notes.

The agency receives the request and contacts the candidate to confirm availability.

### 10.2 Interview Coordination Workflow

1. Client requests an interview.
2. Agency receives the request.
3. Agency contacts the candidate.
4. Candidate confirms availability or requests another time.
5. Agency confirms the date and time with the client.
6. System records the final interview details.
7. Notifications are sent to the client and candidate.
8. Interview takes place.
9. Agency records attendance.
10. Client submits feedback and decision.
11. Candidate status is updated.

An interview should not be marked as confirmed until the candidate and client have both confirmed the final details.

### 10.3 Online Interview

For online interviews:

- Record the meeting platform.
- Save the meeting link securely.
- Record date, time, and time zone.
- Send the details to the client and candidate.
- Track confirmation from both parties.
- Record attendance and feedback after the interview.

### 10.4 Physical Interview at the Client's Office

The client may want to interview the candidate at its own office. The agency does not need to attend the interview.

The system must support this complete process:

1. Client selects **Physical Interview**.
2. Client enters the office address, date, time, interviewer, and any instructions.
3. Agency contacts the candidate and confirms availability.
4. Agency shares the interview details with the candidate.
5. Agency confirms the candidate's attendance intention.
6. Agency sends the final confirmation to the client.
7. Candidate visits the client's office directly.
8. Client conducts the interview without requiring agency staff to be present.
9. Client confirms whether the candidate attended.
10. Client submits interview feedback and selects a result.
11. Agency follows up if feedback is not submitted within the configured period.

The system should record:

- Interview reference.
- Candidate reference.
- Client and vacancy.
- Interview location.
- Date and time.
- Candidate confirmation.
- Client confirmation.
- Attendance status.
- Client feedback.
- Interview outcome.
- Any rescheduling or cancellation history.

### 10.5 Physical Interview Attendance

Use the following attendance statuses:

- Awaiting Confirmation
- Confirmed by Candidate
- Confirmed by Client
- Both Confirmed
- Candidate Attended
- Candidate Did Not Attend
- Client Cancelled
- Candidate Cancelled
- Rescheduled
- Completed

The client should have a simple action to confirm attendance after the interview.

If the client does not update attendance, the agency should be able to follow up and record the response manually.

### 10.6 Interview Feedback and Result

After an interview, the client should submit:

- Interview rating, if used.
- Strengths.
- Areas of concern.
- Overall feedback.
- Decision: Selected, Rejected, or Further Interview Required.
- Proposed salary, if selected.
- Expected joining date, if selected.
- Additional comments.

The agency can also record its own internal notes, which must not be visible to the client.

### 10.7 Multiple Interview Rounds

A candidate may have more than one interview round.

Each round must be stored as a separate interview record linked to the same candidate submission. Do not overwrite previous interview details or feedback.

---

## 11. Selection and Hiring Confirmation

When the client selects a candidate:

1. Client marks the candidate as Selected.
2. Client provides the proposed salary and expected joining date.
3. Agency confirms the selection with the client.
4. Agency contacts the candidate to confirm acceptance.
5. Agency records the agreed employment details.
6. System marks the candidate submission as Selected or Offer in Progress.
7. Once the candidate accepts, the status becomes Offer Accepted.
8. When the candidate actually joins, the agency records the joining date and supporting confirmation.
9. The placement becomes Joined or Successfully Placed.
10. The system calculates the final recruitment fee according to the agreed terms.

Suggested selection statuses:

- Selected by Client
- Offer in Progress
- Offer Sent
- Offer Accepted
- Offer Declined
- Joining Pending
- Joined
- Placement Completed
- Placement Cancelled

Do not automatically mark a candidate as hired just because the client selected the candidate after an interview. Selection, offer acceptance, and actual joining should be separate milestones.

The agreement must define the exact event that triggers the recruitment fee, such as selection, offer acceptance, or joining. The system should use the agreed trigger for that specific client or request.

---

## 12. Recruitment Fee and Payment Management

The module must support standard payment and an optional 50% advance payment arrangement for selected clients.

### 12.1 Fee Configuration

The admin should configure the recruitment fee for each client request or vacancy.

Possible fee methods:

- Fixed recruitment fee.
- Percentage of the candidate's agreed annual salary.
- Percentage of another agreed salary basis.
- Custom amount entered by admin.

The fee method, calculation basis, currency, taxes, due date, and payment milestones must be saved before the recruitment process proceeds.

The system should display a clear fee breakdown to authorised users.

### 12.2 Standard Payment Option

For clients using standard payment terms:

1. Candidate is selected and reaches the agreed payment trigger.
2. System calculates the recruitment fee.
3. Admin reviews and confirms the fee.
4. System generates an invoice.
5. Client receives the invoice.
6. Client pays according to the agreed due date.
7. Admin records or verifies payment.
8. Invoice is marked Paid when the full amount is received.

The payment trigger must follow the signed agreement, not an assumed default.

### 12.3 Optional 50% Advance Payment

The admin can enable an advance payment arrangement for selected clients or requests.

This option must not be enabled automatically for every client.

Admin controls:

- Enable advance payment: Yes or No.
- Advance percentage: Default 50%.
- Remaining percentage: Automatically calculated.
- Advance due date.
- Remaining payment trigger.
- Refund policy.
- Applicable client request or vacancy.

Example:

- Total agreed recruitment fee: PKR 100,000.
- Advance required: 50%, PKR 50,000.
- Remaining amount: 50%, PKR 50,000.

Payment stages:

**Stage 1: Advance Invoice**
1. Admin enables the advance option.
2. System generates an advance invoice for 50% of the agreed fee.
3. Client pays the advance.
4. Admin verifies the payment.
5. Request moves to the applicable sourcing or recruitment stage.

**Stage 2: Final Payment**
1. Candidate completes the interview process.
2. Client selects a candidate.
3. Candidate accepts the offer and/or joins, according to the agreed fee trigger.
4. System generates the remaining invoice.
5. Client pays the balance.
6. Admin verifies the payment.
7. Placement and payment records are closed.

If the advance is refundable under the policy below, the system must show it as a refundable advance until the refund conditions are resolved. Do not treat it as automatically earned revenue.

### 12.4 Advance Payment Configuration Per Client

The admin should be able to configure the payment arrangement separately for each client or request.

Example settings:

- Client: ABC Company
- Recruitment fee: PKR 100,000
- Advance payment: Enabled
- Advance percentage: 50%
- Advance amount: PKR 50,000
- Remaining amount: PKR 50,000
- Refund policy: Refund if the interview process ends without a candidate being selected, subject to the agreed terms.
- Final payment trigger: Candidate joining, or another agreed event.

The admin must be able to use standard payment terms for other clients.

Changes to payment terms after the client has accepted the agreement should require authorised approval and a recorded agreement update. Do not silently change an existing payment arrangement.

---

## 13. Advance Refund Policy

### 13.1 Required Business Rule

For clients whose request has an approved refundable 50% advance arrangement:

**If the interview process is completed and the client does not select any candidate, the advance payment will be returned to the client.**

This rule must be clearly shown in the client's agreed terms before payment is collected.

### 13.2 When the Refund Applies

A refund can be initiated when:

- The client has paid the advance.
- The agency has submitted suitable candidates under the agreed request.
- The relevant interview process has taken place or the client has formally completed the review process.
- The client confirms that no candidate has been selected.
- The request is closed as No Selection.
- The admin verifies that the agreed refund conditions have been met.

The system should not automatically refund money merely because a client rejects one candidate. The request may continue with other candidates unless the client confirms that recruitment is complete and no candidate has been selected.

### 13.3 Refund Workflow

1. Client confirms that no candidate has been selected and requests closure of the recruitment request.
2. Agency reviews candidate submissions, interview records, and client feedback.
3. Admin verifies that the request meets the refundable advance conditions.
4. System calculates the refundable advance amount.
5. Admin approves or rejects the refund with a recorded reason.
6. If approved, finance processes the refund using the supported payment method.
7. Admin records the refund transaction reference, date, amount, and proof where available.
8. Client receives a refund confirmation.
9. Request status becomes Closed, No Selection, and Refunded.

### 13.4 Refund Statuses

- Not Applicable
- Advance Awaiting Payment
- Advance Paid
- Refund Eligibility Pending
- Refund Requested
- Under Review
- Refund Approved
- Refund Rejected
- Refund Processing
- Partially Refunded
- Refunded

### 13.5 Important Refund Conditions

The agreement must clarify what happens in situations such as:

- Client cancels before interviews begin.
- Client stops responding.
- Client refuses to attend scheduled interviews.
- Candidate withdraws or does not attend.
- Client hires a candidate introduced by the agency outside the recorded process.
- Client selects a candidate but later changes its mind.
- Client asks the agency to continue searching instead of closing the request.

Do not invent automatic refund outcomes for these cases. Make the policy configurable and require the relevant terms to be approved by the admin and accepted by the client.

The specific rule requested for this module is that, where the refundable advance terms apply, if the completed interview process ends with no candidate selected, the advance is returned.

Refund processing must be recorded separately from invoice cancellation. A refund is a financial transaction and must have its own audit record.

---

## 14. Invoices, Receipts, and Financial Records

The module should support:

- Advance invoices.
- Final recruitment fee invoices.
- Payment receipts.
- Refund records.
- Outstanding balance tracking.
- Partial payments, if allowed by admin.
- Multiple currencies, if the existing finance module supports them.
- Downloadable PDF documents.

Each financial record should contain:

- Unique reference number.
- Client.
- Related request and vacancy.
- Related candidate or placement, where applicable.
- Amount and currency.
- Invoice date.
- Due date.
- Payment method.
- Payment reference.
- Payment verification status.
- Created by.
- Verified by.
- Notes and attachments.

Payment statuses:

- Draft
- Issued
- Awaiting Payment
- Partially Paid
- Paid
- Overdue
- Cancelled
- Refund Pending
- Partially Refunded
- Refunded

Do not mark a payment as received merely because an invoice was generated. Payment must be verified through the payment provider or by an authorised finance/admin user.

If the existing project already has a finance module, integrate with it instead of creating a second, disconnected payment system.

---

## 15. Notifications and Reminders

Send notifications for important events.

### Client Notifications

- Request submitted.
- Request approved or changes requested.
- Vacancy published, if client-facing.
- New anonymous candidates submitted.
- Interview confirmation required.
- Interview scheduled or rescheduled.
- Interview feedback pending.
- Candidate selected.
- Invoice generated.
- Advance payment received or awaiting payment.
- Refund approved, rejected, or completed.
- Placement completed.

### Candidate Notifications

- Application received.
- Screening or contact request.
- Interview availability requested.
- Interview confirmed.
- Interview rescheduled or cancelled.
- Selection or offer update, where appropriate.

### Admin and Recruitment Staff Notifications

- New client request.
- Client changes submitted.
- New candidate application.
- Candidate submitted for approval.
- Client shortlisted or rejected a candidate.
- Interview requested.
- Interview confirmation pending.
- Interview feedback overdue.
- Candidate selected.
- Payment overdue.
- Refund requested.
- Refund awaiting approval.

Notifications should use the existing project's notification and email infrastructure. Avoid sending duplicate notifications for the same event.

---

## 16. Dashboards and Main Screens

### 16.1 Admin Dashboard

Show summary figures such as:

- New client requests.
- Requests awaiting approval.
- Active vacancies.
- Candidates awaiting screening.
- Candidates awaiting profile approval.
- Profiles shared with clients.
- Interviews scheduled.
- Feedback pending.
- Candidates selected.
- Placements completed.
- Advance payments received.
- Outstanding invoices.
- Refunds awaiting approval.

### 16.2 Client Dashboard

Show:

- Active employee requests.
- Vacancies.
- Candidates submitted.
- Candidates awaiting review.
- Shortlisted candidates.
- Upcoming interviews.
- Interviews awaiting feedback.
- Selected candidates.
- Invoices and payments.
- Refund status, where applicable.

### 16.3 Recruitment Staff Dashboard

Show:

- Assigned vacancies.
- New candidates.
- Candidates awaiting screening.
- Profiles to prepare.
- Profiles awaiting admin approval.
- Interviews to coordinate.
- Candidate follow-ups.
- Pending feedback.

### 16.4 Suggested Navigation

Use the existing project's layout and navigation style. Suggested module sections:

- Overview
- Client Requests
- Vacancies
- Candidates
- Candidate Submissions
- Interviews
- Placements
- Agreements
- Invoices
- Payments
- Refunds
- Reports
- Settings

Only show sections that the current user has permission to access.

---

## 17. Reports

Admin should be able to generate reports for:

- Client requests by status.
- Vacancies by status.
- Candidates by vacancy.
- Candidate submission history.
- Client response and rejection reasons.
- Interview schedule and attendance.
- Interview-to-selection conversion.
- Successful placements.
- Recruitment fees earned.
- Advance payments received.
- Outstanding balances.
- Refunds issued.
- Recruitment performance by staff member.

Reports should support date filters, client filters, request filters, status filters, and export to CSV or PDF if the existing project supports these formats.

---

## 18. Audit Trail and Anti-Bypass Controls

The system should maintain a reliable history of important actions.

Record:

- Who created or changed a client request.
- Who approved a vacancy.
- Who added or updated a candidate.
- Who generated and approved an anonymous profile.
- When a profile was shared with a client.
- Which client user viewed or downloaded it.
- Which candidate was shortlisted or rejected.
- Who requested and confirmed an interview.
- Interview attendance and feedback.
- Candidate selection and joining confirmation.
- Agreement acceptance and version.
- Invoice creation and payment verification.
- Refund request, approval, and completion.

Use server-side permission checks. Hiding a button in the frontend is not sufficient security.

Additional controls:

- Keep original CVs private.
- Share only approved redacted CVs.
- Use candidate reference numbers in client-facing screens.
- Watermark client documents.
- Restrict file access to the correct client and candidate submission.
- Record profile views and downloads.
- Require agreement acceptance before identity-revealing introductions.
- Keep a record of the candidate introduction date.
- Require admin approval for changes to fees and refund decisions.

These controls support evidence and accountability. They cannot technically guarantee that two people will never exchange contact details outside the platform. The agreement and documented introduction history are also important.

---

## 19. Suggested Data Structure

Adapt these entities to the existing database and naming conventions. Do not create duplicate tables if equivalent models already exist.

### ClientRequest

- id
- clientId
- requestReference
- title
- jobTitle
- department
- numberOfOpenings
- location
- employmentType
- experienceRequired
- educationRequired
- requiredSkills
- responsibilities
- salaryMin
- salaryMax
- currency
- requiredJoiningDate
- jobDescription
- priority
- status
- internalNotes
- createdAt
- updatedAt

### Vacancy

- id
- clientRequestId
- clientId
- vacancyReference
- title
- description
- visibility
- applicationDeadline
- numberOfOpenings
- status
- publishedAt
- closedAt
- createdAt
- updatedAt

### Candidate

- id
- candidateReference
- fullName
- email
- phone
- whatsapp
- location
- education
- experience
- skills
- currentSalary
- expectedSalary
- noticePeriod
- availability
- originalCvFileId
- source
- consentStatus
- createdAt
- updatedAt

### CandidateSubmission

This connects a candidate to a particular vacancy and client.

- id
- candidateId
- vacancyId
- clientRequestId
- clientId
- submissionReference
- anonymousProfile
- redactedCvFileId
- redactionStatus
- approvalStatus
- clientStatus
- submittedAt
- viewedAt
- createdAt
- updatedAt

### CandidateProfileVersion

- id
- candidateSubmissionId
- version
- anonymousProfileData
- redactedCvFileId
- approvedBy
- approvedAt
- createdAt

### Interview

- id
- candidateSubmissionId
- interviewReference
- roundNumber
- interviewType
- scheduledAt
- timezone
- location
- meetingLink
- interviewerName
- candidateConfirmation
- clientConfirmation
- attendanceStatus
- feedback
- result
- rescheduledFromId
- createdAt
- updatedAt

### Placement

- id
- candidateSubmissionId
- clientRequestId
- clientId
- candidateId
- selectedAt
- offerStatus
- offerSalary
- expectedJoiningDate
- actualJoiningDate
- feeTriggerReachedAt
- status
- createdAt
- updatedAt

### RecruitmentAgreement

- id
- clientId
- clientRequestId
- agreementReference
- version
- documentFileId
- feeMethod
- feeValue
- currency
- feeTrigger
- advanceEnabled
- advancePercentage
- refundPolicy
- protectionPeriod
- acceptedBy
- acceptedAt
- status
- createdAt
- updatedAt

### RecruitmentInvoice

- id
- clientId
- clientRequestId
- placementId
- invoiceReference
- invoiceType
- totalFee
- advanceAmount
- balanceAmount
- amountDue
- currency
- issueDate
- dueDate
- status
- createdAt
- updatedAt

### RecruitmentPayment

- id
- invoiceId
- clientId
- amount
- currency
- paymentMethod
- transactionReference
- paymentDate
- verificationStatus
- verifiedBy
- notes
- createdAt

### RecruitmentRefund

- id
- paymentId
- invoiceId
- clientId
- amount
- reason
- eligibilityStatus
- approvalStatus
- approvedBy
- refundMethod
- refundReference
- refundedAt
- notes
- createdAt
- updatedAt

### RecruitmentActivityLog

- id
- actorUserId
- clientId
- entityType
- entityId
- action
- previousValue
- newValue
- ipAddress, if already supported and appropriate
- createdAt

Use proper foreign keys, indexes, access controls, and transaction handling. Store money using a safe decimal representation, not floating-point arithmetic.

---

## 20. Important Business Rules

1. A client can only access its own requests, vacancies, candidate submissions, interviews, agreements, invoices, and payments.
2. A client must not see candidate identity or contact information during the anonymous review stage.
3. Original CVs must never be exposed through client-facing APIs or file links.
4. A redacted CV must be reviewed and approved before sharing.
5. Every candidate submission must be linked to a client request and vacancy.
6. Every interview must be linked to a candidate submission.
7. Physical interviews must be supported without requiring agency staff to attend.
8. Candidate selection, offer acceptance, and actual joining must be separate statuses.
9. The recruitment fee must follow the agreed fee trigger stored in the accepted agreement.
10. Advance payment must be optional and controlled by an authorised admin.
11. The default advance percentage may be 50%, but it must be configurable.
12. The remaining balance must be calculated automatically.
13. A refundable advance must remain traceable until the refund decision is completed.
14. Where the accepted refundable policy applies, if the interview process ends with no candidate selected, the advance must be returned.
15. Refunds require an approval and transaction record.
16. No financial record should be silently deleted. Use cancellation, reversal, or refund records.
17. Changes to accepted commercial terms must be recorded and agreed.
18. All important actions must be logged.
19. All permissions must be enforced on the backend.
20. Existing project features must continue working after this module is added.

---

## 21. Suggested End-to-End Example

A client needs two customer support employees.

1. Client logs in and submits a request for two employees.
2. Admin reviews and approves the request.
3. Admin creates a vacancy and makes it available to candidates.
4. Candidates apply, and recruitment staff also add suitable sourced candidates.
5. Recruitment staff screen the candidates and select suitable profiles.
6. Staff prepare anonymous profiles and redacted CVs.
7. Admin reviews and approves the profiles.
8. Client sees candidate references and redacted CVs, without names or contact details.
9. Client shortlists two candidates and requests interviews.
10. One interview is online and the other is at the client's office.
11. Agency coordinates both interviews and records confirmations.
12. Client submits attendance and feedback.
13. Client selects one candidate and rejects the other.
14. Agency confirms the selected candidate's offer and joining details.
15. The system follows the fee trigger in the accepted agreement.
16. If the client has standard terms, the system generates the agreed recruitment fee invoice at the configured trigger.
17. If the admin enabled the 50% advance option, the system records the advance already paid and generates the remaining balance at the agreed trigger.
18. Client pays the balance, and admin verifies it.
19. The placement is marked completed and the request remains available in the client's history.

**No-selection example:** If the client completes the agreed interview process and confirms that no candidate has been selected, and the request has a refundable advance arrangement, the admin reviews and approves the refund. Finance records the returned advance, and the request is closed as No Selection and Refunded.

---

## 22. Development Instructions for Cursor

Implement this module only after reviewing the existing project and confirming the current structure.

### Phase 1: Project Inspection

Before coding:

1. Inspect the frontend and backend structure.
2. Identify the existing authentication and role-permission system.
3. Identify client and staff models.
4. Identify file storage and document upload services.
5. Identify email and notification services.
6. Identify existing invoice, payment, and finance functionality.
7. Identify UI components, tables, forms, modals, and design tokens.
8. Identify existing API patterns, validation, error handling, and audit logging.
9. Provide a short implementation plan showing which existing files and services will be reused.

Do not replace existing architecture or introduce a second system for something the project already supports.

### Phase 2: Database and Backend

Implement:

- Database models and migrations.
- Relationships and indexes.
- Request and vacancy APIs.
- Candidate and candidate-submission APIs.
- Anonymous profile generation.
- Secure CV redaction and private file access.
- Admin approval workflows.
- Client review and shortlist APIs.
- Interview scheduling and attendance APIs.
- Selection and placement APIs.
- Agreement and fee configuration.
- Advance payment and balance calculation.
- Refund eligibility and approval workflow.
- Notifications and activity logs.

Validate permissions on every relevant endpoint. Validate file access on the server. Never rely on frontend-only restrictions.

### Phase 3: Frontend

Build screens using the existing project's design system:

- Client request form.
- Client request list and detail.
- Admin request review.
- Vacancy management.
- Candidate management.
- Candidate screening.
- Anonymous profile preview.
- Redacted CV preview.
- Client candidate review.
- Interview calendar and interview details.
- Physical interview confirmation.
- Selection and placement management.
- Agreement and payment settings.
- Invoices and payment history.
- Refund management.
- Reports and activity history.

Keep the UI consistent with the existing application. Do not redesign unrelated screens.

### Phase 4: Financial Workflow

Test the complete financial process:

- Standard payment.
- Advance disabled.
- Advance enabled at 50%.
- Different advance percentage if admin changes it.
- Advance payment recorded.
- Remaining balance calculation.
- Full payment verification.
- Refund eligibility.
- Refund approval and rejection.
- Refund transaction recording.
- No-selection closure.
- Changes to accepted terms.

Use decimal-safe calculations and database transactions for financial operations.

### Phase 5: Testing

Test at least these scenarios:

1. Client submits a request successfully.
2. Admin approves and publishes a vacancy.
3. Candidate applies and staff add a sourced candidate.
4. Staff screen and submit a candidate.
5. Anonymous profile contains no identifying information.
6. Redacted CV cannot reveal hidden text or metadata.
7. Client cannot access original CV.
8. Client A cannot access Client B's data.
9. Client shortlists and rejects candidates.
10. Client requests an online interview.
11. Client requests a physical interview at its office.
12. Candidate and client confirmations are recorded.
13. Attendance and feedback are saved.
14. Multiple interview rounds preserve history.
15. Candidate is selected, accepts an offer, and joins.
16. Standard recruitment invoice is generated at the agreed trigger.
17. Admin enables a 50% advance for one client but not another.
18. Advance and remaining balance are calculated correctly.
19. No-selection refundable advance is approved and recorded as refunded.
20. Refund is not issued twice.
21. Unauthorised staff cannot change fees or approve refunds.
22. Existing project modules continue to work.

### Phase 6: Completion

After implementation:

- Run migrations safely.
- Run existing tests and add tests for this module.
- Run frontend and backend builds.
- Fix errors introduced by the module.
- Verify role permissions.
- Verify file privacy.
- Verify payment and refund calculations.
- Provide a summary of completed features.
- List any integrations or legal agreement details that still require configuration.

Do not mark a feature complete if it is only a visual screen without a working backend flow.

---

## 23. Items Requiring Business Approval Before Launch

Confirm these details with the agency before enabling the module in production:

- Exact recruitment fee method and amount.
- Whether the fee is triggered by selection, offer acceptance, or joining for each service.
- Whether the 50% advance is refundable in every applicable no-selection case.
- What happens if the client cancels before interviews.
- What happens if the candidate withdraws or does not attend.
- What happens if the client hires an introduced candidate later.
- Candidate protection period.
- Any replacement guarantee.
- Supported payment methods and currencies.
- Refund processing time.
- Required agreement wording and electronic acceptance method.
- Candidate consent and personal-data retention requirements.

The requested default business rule is: **for a client/request where the admin enables the refundable 50% advance terms, if the interview process ends and the client selects no candidate, the advance is returned according to the accepted agreement.**

The final agreement, privacy wording, non-circumvention terms, and refund policy should be reviewed by a qualified lawyer for the applicable jurisdiction before production use.
