-- Each meeting keeps its own Registration Information page (lib/registration-info.server.ts): the next meeting's
-- shows at /registration, a past one at /registration-<year>-<season>, as on the old site. Spring 2027's starts as
-- a copy of the page 0063 seeded, which nothing reads now (expand-only here; the live row is removed by hand). The
-- old site's five kept Registration pages (live-snapshot-2026-12-07) come over as written, without their dead
-- Register and Submit links.
INSERT OR IGNORE INTO `page` (`slug`, `source`, `title`, `description`, `html`, `render_version`, `search_fields`, `published_at`, `created_at`, `updated_at`) SELECT 'registration-2027-spring', `source`, `title`, `description`, `html`, `render_version`, `search_fields`, `published_at`, `created_at`, `updated_at` FROM `page` WHERE `slug` = 'registration';--> statement-breakpoint
INSERT OR IGNORE INTO `page` (`slug`, `source`, `title`, `description`, `html`, `render_version`, `published_at`, `created_at`, `updated_at`) VALUES ('registration-2023-spring', '---
title: "Registration Information"
description: "Registration fees, deadlines and answers for the 2023 Spring Meeting of the Texas Branch ASM."
---

## Meeting Registration

- $45/Presenting Student
- $60/Non-presenting Student
- $85/Other (Guest)
- $95/Postdoctoral Fellow
- $130/Faculty

Deadline: March 20, 2023

## Abstract Submission

250 word limit

Deadline: March 1, 2023

## Frequently Asked Questions

### What are the presentation formats?

Student oral presentations are 15 minutes. Please prepare a presentation of 8-10 minutes with 5-7 minutes for questions.

Posters should be printed 32 inches high × 40 inches wide.

### What if I am not accepted for an oral presentation?

If you submitted an abstract for an oral presentation, but was not accepted, you are invited to present a poster in their notification email.

### Are there awards for student presentations?

Yes, there are awards for undergraduate and graduate student oral and poster presentations.

### Who do I contact for help?

You can contact the meeting organizers:

- Jennifer Hennigan, [jah20c@acu.edu](mailto:jah20c@acu.edu)
- Dustin Edwards, [dcedwards@tarleton.edu](mailto:dcedwards@tarleton.edu)

### Is there a hotel group rate?

Yes, accommodations through MCM Elegant Suites are available to book at a block group rate until Wednesday, February 22, 2023 at [this link](https://www.reseze.net/servlet/SendPage?hotelid=1352&skipfirstpage=true&page=3209308) only. Please DO NOT go directly to the MCM Elegant website as you will not be able to book there. Additional nearby hotels that are not part of the group rate can be found listed on the meeting website.
', 'Registration Information', 'Registration fees, deadlines and answers for the 2023 Spring Meeting of the Texas Branch ASM.', '<h2 id="meeting-registration">Meeting Registration<a class="heading-anchor" aria-label="Link to section: Meeting Registration" href="#meeting-registration">#</a></h2>
<ul>
<li>$45/Presenting Student</li>
<li>$60/Non-presenting Student</li>
<li>$85/Other (Guest)</li>
<li>$95/Postdoctoral Fellow</li>
<li>$130/Faculty</li>
</ul>
<p>Deadline: March 20, 2023</p>
<h2 id="abstract-submission">Abstract Submission<a class="heading-anchor" aria-label="Link to section: Abstract Submission" href="#abstract-submission">#</a></h2>
<p>250 word limit</p>
<p>Deadline: March 1, 2023</p>
<h2 id="frequently-asked-questions">Frequently Asked Questions<a class="heading-anchor" aria-label="Link to section: Frequently Asked Questions" href="#frequently-asked-questions">#</a></h2>
<h3 id="what-are-the-presentation-formats">What are the presentation formats?<a class="heading-anchor" aria-label="Link to section: What are the presentation formats?" href="#what-are-the-presentation-formats">#</a></h3>
<p>Student oral presentations are 15 minutes. Please prepare a presentation of 8-10 minutes with 5-7 minutes for questions.</p>
<p>Posters should be printed 32 inches high × 40 inches wide.</p>
<h3 id="what-if-i-am-not-accepted-for-an-oral-presentation">What if I am not accepted for an oral presentation?<a class="heading-anchor" aria-label="Link to section: What if I am not accepted for an oral presentation?" href="#what-if-i-am-not-accepted-for-an-oral-presentation">#</a></h3>
<p>If you submitted an abstract for an oral presentation, but was not accepted, you are invited to present a poster in their notification email.</p>
<h3 id="are-there-awards-for-student-presentations">Are there awards for student presentations?<a class="heading-anchor" aria-label="Link to section: Are there awards for student presentations?" href="#are-there-awards-for-student-presentations">#</a></h3>
<p>Yes, there are awards for undergraduate and graduate student oral and poster presentations.</p>
<h3 id="who-do-i-contact-for-help">Who do I contact for help?<a class="heading-anchor" aria-label="Link to section: Who do I contact for help?" href="#who-do-i-contact-for-help">#</a></h3>
<p>You can contact the meeting organizers:</p>
<ul>
<li>Jennifer Hennigan, <a href="mailto:jah20c@acu.edu" data-link="address">jah20c@acu.edu</a></li>
<li>Dustin Edwards, <a href="mailto:dcedwards@tarleton.edu" data-link="address">dcedwards@tarleton.edu</a></li>
</ul>
<h3 id="is-there-a-hotel-group-rate">Is there a hotel group rate?<a class="heading-anchor" aria-label="Link to section: Is there a hotel group rate?" href="#is-there-a-hotel-group-rate">#</a></h3>
<p>Yes, accommodations through MCM Elegant Suites are available to book at a block group rate until Wednesday, February 22, 2023 at <a href="https://www.reseze.net/servlet/SendPage?hotelid=1352&#x26;skipfirstpage=true&#x26;page=3209308">this link</a> only. Please DO NOT go directly to the MCM Elegant website as you will not be able to book there. Additional nearby hotels that are not part of the group rate can be found listed on the meeting website.</p>', '27', 1796688000000, 1796688000000, 1796688000000);--> statement-breakpoint
INSERT OR IGNORE INTO `page` (`slug`, `source`, `title`, `description`, `html`, `render_version`, `published_at`, `created_at`, `updated_at`) VALUES ('registration-2024-spring', '---
title: "Registration Information"
description: "Registration fees, deadlines and answers for the 2024 Spring Meeting of the Texas Branch ASM."
---

## Meeting Registration

- $25/Saturday Only
- $45/Presenting Student
- $60/Non-presenting Student
- $60/Other (Guest)
- $95/Postdoctoral Fellow
- $130/Faculty

Deadline: March 8, 2024

## Abstract Submission

250 word limit

Deadline: February 23, 2024

## Frequently Asked Questions

### What are the presentation formats?

Student oral presentations are 15 minutes. Please prepare a presentation of 8-10 minutes with 5-7 minutes for questions.

Posters should be printed 32 inches high × 40 inches wide.

### What if I am not accepted for an oral presentation?

If you submitted an abstract for an oral presentation, but was not accepted, you will be invited to present a poster in the notification email.

### Are there awards for student presentations?

Yes, there are awards for undergraduate and graduate student oral and poster presentations.

### Who do I contact for help?

You can contact the meeting organizers:

- Jennifer Hennigan, [jah20c@acu.edu](mailto:jah20c@acu.edu)
- William Cody, [wcody@udallas.edu](mailto:wcody@udallas.edu)
- Dustin Edwards, [dcedwards@tarleton.edu](mailto:dcedwards@tarleton.edu)

### Is there a hotel group rate?

The registration fee includes bunk house lodging, Thursday dinner, all meals on Friday and breakfast on Saturday. Please bring your own bedding, towels and toiletries. If you are interested in hotel accommodations, Mt. Lebanon offers double occupancy hotel rooms. A limited number are reserved for our group and will be available on a first come first served basis reserved through the Registration page.

Other hotels in the Cedar Hill area can also be found on the [hotels.com](http://www.hotels.com/) website.
', 'Registration Information', 'Registration fees, deadlines and answers for the 2024 Spring Meeting of the Texas Branch ASM.', '<h2 id="meeting-registration">Meeting Registration<a class="heading-anchor" aria-label="Link to section: Meeting Registration" href="#meeting-registration">#</a></h2>
<ul>
<li>$25/Saturday Only</li>
<li>$45/Presenting Student</li>
<li>$60/Non-presenting Student</li>
<li>$60/Other (Guest)</li>
<li>$95/Postdoctoral Fellow</li>
<li>$130/Faculty</li>
</ul>
<p>Deadline: March 8, 2024</p>
<h2 id="abstract-submission">Abstract Submission<a class="heading-anchor" aria-label="Link to section: Abstract Submission" href="#abstract-submission">#</a></h2>
<p>250 word limit</p>
<p>Deadline: February 23, 2024</p>
<h2 id="frequently-asked-questions">Frequently Asked Questions<a class="heading-anchor" aria-label="Link to section: Frequently Asked Questions" href="#frequently-asked-questions">#</a></h2>
<h3 id="what-are-the-presentation-formats">What are the presentation formats?<a class="heading-anchor" aria-label="Link to section: What are the presentation formats?" href="#what-are-the-presentation-formats">#</a></h3>
<p>Student oral presentations are 15 minutes. Please prepare a presentation of 8-10 minutes with 5-7 minutes for questions.</p>
<p>Posters should be printed 32 inches high × 40 inches wide.</p>
<h3 id="what-if-i-am-not-accepted-for-an-oral-presentation">What if I am not accepted for an oral presentation?<a class="heading-anchor" aria-label="Link to section: What if I am not accepted for an oral presentation?" href="#what-if-i-am-not-accepted-for-an-oral-presentation">#</a></h3>
<p>If you submitted an abstract for an oral presentation, but was not accepted, you will be invited to present a poster in the notification email.</p>
<h3 id="are-there-awards-for-student-presentations">Are there awards for student presentations?<a class="heading-anchor" aria-label="Link to section: Are there awards for student presentations?" href="#are-there-awards-for-student-presentations">#</a></h3>
<p>Yes, there are awards for undergraduate and graduate student oral and poster presentations.</p>
<h3 id="who-do-i-contact-for-help">Who do I contact for help?<a class="heading-anchor" aria-label="Link to section: Who do I contact for help?" href="#who-do-i-contact-for-help">#</a></h3>
<p>You can contact the meeting organizers:</p>
<ul>
<li>Jennifer Hennigan, <a href="mailto:jah20c@acu.edu" data-link="address">jah20c@acu.edu</a></li>
<li>William Cody, <a href="mailto:wcody@udallas.edu" data-link="address">wcody@udallas.edu</a></li>
<li>Dustin Edwards, <a href="mailto:dcedwards@tarleton.edu" data-link="address">dcedwards@tarleton.edu</a></li>
</ul>
<h3 id="is-there-a-hotel-group-rate">Is there a hotel group rate?<a class="heading-anchor" aria-label="Link to section: Is there a hotel group rate?" href="#is-there-a-hotel-group-rate">#</a></h3>
<p>The registration fee includes bunk house lodging, Thursday dinner, all meals on Friday and breakfast on Saturday. Please bring your own bedding, towels and toiletries. If you are interested in hotel accommodations, Mt. Lebanon offers double occupancy hotel rooms. A limited number are reserved for our group and will be available on a first come first served basis reserved through the Registration page.</p>
<p>Other hotels in the Cedar Hill area can also be found on the <a href="http://www.hotels.com/" data-link="address">hotels.com</a> website.</p>', '27', 1796688000000, 1796688000000, 1796688000000);--> statement-breakpoint
INSERT OR IGNORE INTO `page` (`slug`, `source`, `title`, `description`, `html`, `render_version`, `published_at`, `created_at`, `updated_at`) VALUES ('registration-2025-fall', '---
title: "Registration Information"
description: "Registration fees, deadlines and answers for the 2025 Fall Meeting of the Texas Branch ASM."
---

Host-Pathogen-Environment Interactions for All

## Meeting Registration

Deadline: October 15, 2025

- $45/Presenting Student
- $60/Non-presenting Student
- $60/Other (Guest)
- $95/Research Technician/Staff
- $95/Postdoctoral Fellow
- $120/Jr Faculty (Instr or Asst)
- $130/Faculty/Industry

## Abstract Submission

Deadline: October 1, 2025

250 word limit

## Tours

- 2:30-3:15 pm Public Health Laboratories of East Texas
- 3:15-4:00 pm Immersive Learning Experience (SMILE) Lab

## Frequently Asked Questions

### What are the presentation formats?

Student oral presentations are 15 minutes. Please prepare a presentation of 8-10 minutes with 5-7 minutes for questions.

Posters should be printed 36 inches high × 48 inches wide.

### What if I am not accepted for an oral presentation?

If you submitted an abstract for an oral presentation, but was not accepted, you will be invited to present a poster in the notification email.

### Are there awards for student presentations?

Yes, there are awards for undergraduate and graduate student oral and poster presentations.

### Where do I park?

Park in Lots 15, 6, or 7, or the garage. The event will be located nearby at the University Center.

- UC (University Center) 3060 Alumni Circle
- Garage: Soules College of Business, 3501 Liberty Ln
- Lot 15: Across the street from Soules Business College; GPS: 32.31335, -95.04038
- Lot 6: Old Omen Street; GPS 31.3180, -95.2942
- Lot 7: Old Omen and Varsity Drive; GPS: 32.318710,-95.250800

### Is there a hotel group rate?

Holiday Inn Express & Suites South Tyler

- Address: 2421 ESE Loop 323, Tyler, TX 75701
- Dates Available: October 30 – November 1, 2025
- Rate: $99.00 per night (Standard King, single/double)
- Reservation Deadline: September 30, 2025
- Reservation Method: 903-566-0600 (ask for TXASM/UT Tyler Micro Biology group rate)

Holiday Inn – Tyler Conference Center

- Address: 5701 South Broadway, Tyler, TX 75703
- Dates Available: October 30 – November 1, 2025
- Rate: $110.00 per night (King or Double Queen)
- Reservation Deadline: October 21, 2025
- Reservation Method: 903-561-5800 (ask for UTT Micro Biology Rooms block)

Staybridge Suites Tyler – University Area

- Address: 2759 McDonald Rd, Tyler, TX 75701
- Dates Available: October 30 – November 1, 2025
- Rate: $124.00 per night (Standard King Studio)
- Reservation Deadline: No formal cut-off; limited to 30 rooms, early booking encouraged
- Reservation Method: 903-566-1100 (ask for UT Tyler Micro Biology Conference)

### Who do I contact for help?

You can contact the meeting organizers:

- Ali Azghani, [aazghani@uttyler.edu](mailto:aazghani@uttyler.edu)
- Jennifer Honda, [Jennifer.Honda@uttyler.edu](mailto:Jennifer.Honda@uttyler.edu)
- Dustin Edwards, [dcedwards@tarleton.edu](mailto:dcedwards@tarleton.edu)
', 'Registration Information', 'Registration fees, deadlines and answers for the 2025 Fall Meeting of the Texas Branch ASM.', '<p>Host-Pathogen-Environment Interactions for All</p>
<h2 id="meeting-registration">Meeting Registration<a class="heading-anchor" aria-label="Link to section: Meeting Registration" href="#meeting-registration">#</a></h2>
<p>Deadline: October 15, 2025</p>
<ul>
<li>$45/Presenting Student</li>
<li>$60/Non-presenting Student</li>
<li>$60/Other (Guest)</li>
<li>$95/Research Technician/Staff</li>
<li>$95/Postdoctoral Fellow</li>
<li>$120/Jr Faculty (Instr or Asst)</li>
<li>$130/Faculty/Industry</li>
</ul>
<h2 id="abstract-submission">Abstract Submission<a class="heading-anchor" aria-label="Link to section: Abstract Submission" href="#abstract-submission">#</a></h2>
<p>Deadline: October 1, 2025</p>
<p>250 word limit</p>
<h2 id="tours">Tours<a class="heading-anchor" aria-label="Link to section: Tours" href="#tours">#</a></h2>
<ul>
<li>2:30-3:15 pm Public Health Laboratories of East Texas</li>
<li>3:15-4:00 pm Immersive Learning Experience (SMILE) Lab</li>
</ul>
<h2 id="frequently-asked-questions">Frequently Asked Questions<a class="heading-anchor" aria-label="Link to section: Frequently Asked Questions" href="#frequently-asked-questions">#</a></h2>
<h3 id="what-are-the-presentation-formats">What are the presentation formats?<a class="heading-anchor" aria-label="Link to section: What are the presentation formats?" href="#what-are-the-presentation-formats">#</a></h3>
<p>Student oral presentations are 15 minutes. Please prepare a presentation of 8-10 minutes with 5-7 minutes for questions.</p>
<p>Posters should be printed 36 inches high × 48 inches wide.</p>
<h3 id="what-if-i-am-not-accepted-for-an-oral-presentation">What if I am not accepted for an oral presentation?<a class="heading-anchor" aria-label="Link to section: What if I am not accepted for an oral presentation?" href="#what-if-i-am-not-accepted-for-an-oral-presentation">#</a></h3>
<p>If you submitted an abstract for an oral presentation, but was not accepted, you will be invited to present a poster in the notification email.</p>
<h3 id="are-there-awards-for-student-presentations">Are there awards for student presentations?<a class="heading-anchor" aria-label="Link to section: Are there awards for student presentations?" href="#are-there-awards-for-student-presentations">#</a></h3>
<p>Yes, there are awards for undergraduate and graduate student oral and poster presentations.</p>
<h3 id="where-do-i-park">Where do I park?<a class="heading-anchor" aria-label="Link to section: Where do I park?" href="#where-do-i-park">#</a></h3>
<p>Park in Lots 15, 6, or 7, or the garage. The event will be located nearby at the University Center.</p>
<ul>
<li>UC (University Center) 3060 Alumni Circle</li>
<li>Garage: Soules College of Business, 3501 Liberty Ln</li>
<li>Lot 15: Across the street from Soules Business College; GPS: 32.31335, -95.04038</li>
<li>Lot 6: Old Omen Street; GPS 31.3180, -95.2942</li>
<li>Lot 7: Old Omen and Varsity Drive; GPS: 32.318710,-95.250800</li>
</ul>
<h3 id="is-there-a-hotel-group-rate">Is there a hotel group rate?<a class="heading-anchor" aria-label="Link to section: Is there a hotel group rate?" href="#is-there-a-hotel-group-rate">#</a></h3>
<p>Holiday Inn Express &#x26; Suites South Tyler</p>
<ul>
<li>Address: 2421 ESE Loop 323, Tyler, TX 75701</li>
<li>Dates Available: October 30 – November 1, 2025</li>
<li>Rate: $99.00 per night (Standard King, single/double)</li>
<li>Reservation Deadline: September 30, 2025</li>
<li>Reservation Method: 903-566-0600 (ask for TXASM/UT Tyler Micro Biology group rate)</li>
</ul>
<p>Holiday Inn – Tyler Conference Center</p>
<ul>
<li>Address: 5701 South Broadway, Tyler, TX 75703</li>
<li>Dates Available: October 30 – November 1, 2025</li>
<li>Rate: $110.00 per night (King or Double Queen)</li>
<li>Reservation Deadline: October 21, 2025</li>
<li>Reservation Method: 903-561-5800 (ask for UTT Micro Biology Rooms block)</li>
</ul>
<p>Staybridge Suites Tyler – University Area</p>
<ul>
<li>Address: 2759 McDonald Rd, Tyler, TX 75701</li>
<li>Dates Available: October 30 – November 1, 2025</li>
<li>Rate: $124.00 per night (Standard King Studio)</li>
<li>Reservation Deadline: No formal cut-off; limited to 30 rooms, early booking encouraged</li>
<li>Reservation Method: 903-566-1100 (ask for UT Tyler Micro Biology Conference)</li>
</ul>
<h3 id="who-do-i-contact-for-help">Who do I contact for help?<a class="heading-anchor" aria-label="Link to section: Who do I contact for help?" href="#who-do-i-contact-for-help">#</a></h3>
<p>You can contact the meeting organizers:</p>
<ul>
<li>Ali Azghani, <a href="mailto:aazghani@uttyler.edu" data-link="address">aazghani@uttyler.edu</a></li>
<li>Jennifer Honda, <a href="mailto:Jennifer.Honda@uttyler.edu" data-link="address">Jennifer.Honda@uttyler.edu</a></li>
<li>Dustin Edwards, <a href="mailto:dcedwards@tarleton.edu" data-link="address">dcedwards@tarleton.edu</a></li>
</ul>', '27', 1796688000000, 1796688000000, 1796688000000);--> statement-breakpoint
INSERT OR IGNORE INTO `page` (`slug`, `source`, `title`, `description`, `html`, `render_version`, `published_at`, `created_at`, `updated_at`) VALUES ('registration-2026-spring', '---
title: "Registration Information"
description: "Registration fees, deadlines and answers for the 2026 Spring Meeting of the Texas Branch ASM."
---

## Meeting Registration

Early Deadline: March 6, 2026

- $25/Saturday Only
- $45/Presenting Student
- $60/Non-presenting Student
- $60/Other (Guest)
- $95/Postdoctoral Fellow
- $130/Faculty

## Abstract Submission

Deadline: February 27, 2026

250 word limit

## Frequently Asked Questions

### What are the presentation formats?

Student oral presentations are 15 minutes. Please prepare a presentation of 8-10 minutes with 5-7 minutes for questions.

Posters should be printed 36 inches high × 48 inches wide.

### What if I am not accepted for an oral presentation?

If you submitted an abstract for an oral presentation, but was not accepted, you will be invited to present a poster in the notification email.

### Are there awards for student presentations?

Yes, there are awards for undergraduate and graduate student oral and poster presentations.

### Who do I contact for help?

You can contact the meeting organizers:

- Archna Bhasin, [bhasina@wcjc.edu](mailto:bhasina@wcjc.edu)
- Jennifer Hennigan, [jah20c@acu.edu](mailto:jah20c@acu.edu)
- William Cody, [wcody@udallas.edu](mailto:wcody@udallas.edu)

### Is there a hotel group rate?

The registration fee includes bunk house lodging, Thursday dinner, all meals on Friday and breakfast on Saturday. Please bring your own bedding, towels and toiletries. If you are interested in hotel accommodations, Mt. Lebanon offers double occupancy hotel rooms. A limited number are reserved for our group and will be available on a first come first served basis reserved through the Registration page.

Other hotels in the Cedar Hill area can also be found on the [hotels.com](http://www.hotels.com/) website.
', 'Registration Information', 'Registration fees, deadlines and answers for the 2026 Spring Meeting of the Texas Branch ASM.', '<h2 id="meeting-registration">Meeting Registration<a class="heading-anchor" aria-label="Link to section: Meeting Registration" href="#meeting-registration">#</a></h2>
<p>Early Deadline: March 6, 2026</p>
<ul>
<li>$25/Saturday Only</li>
<li>$45/Presenting Student</li>
<li>$60/Non-presenting Student</li>
<li>$60/Other (Guest)</li>
<li>$95/Postdoctoral Fellow</li>
<li>$130/Faculty</li>
</ul>
<h2 id="abstract-submission">Abstract Submission<a class="heading-anchor" aria-label="Link to section: Abstract Submission" href="#abstract-submission">#</a></h2>
<p>Deadline: February 27, 2026</p>
<p>250 word limit</p>
<h2 id="frequently-asked-questions">Frequently Asked Questions<a class="heading-anchor" aria-label="Link to section: Frequently Asked Questions" href="#frequently-asked-questions">#</a></h2>
<h3 id="what-are-the-presentation-formats">What are the presentation formats?<a class="heading-anchor" aria-label="Link to section: What are the presentation formats?" href="#what-are-the-presentation-formats">#</a></h3>
<p>Student oral presentations are 15 minutes. Please prepare a presentation of 8-10 minutes with 5-7 minutes for questions.</p>
<p>Posters should be printed 36 inches high × 48 inches wide.</p>
<h3 id="what-if-i-am-not-accepted-for-an-oral-presentation">What if I am not accepted for an oral presentation?<a class="heading-anchor" aria-label="Link to section: What if I am not accepted for an oral presentation?" href="#what-if-i-am-not-accepted-for-an-oral-presentation">#</a></h3>
<p>If you submitted an abstract for an oral presentation, but was not accepted, you will be invited to present a poster in the notification email.</p>
<h3 id="are-there-awards-for-student-presentations">Are there awards for student presentations?<a class="heading-anchor" aria-label="Link to section: Are there awards for student presentations?" href="#are-there-awards-for-student-presentations">#</a></h3>
<p>Yes, there are awards for undergraduate and graduate student oral and poster presentations.</p>
<h3 id="who-do-i-contact-for-help">Who do I contact for help?<a class="heading-anchor" aria-label="Link to section: Who do I contact for help?" href="#who-do-i-contact-for-help">#</a></h3>
<p>You can contact the meeting organizers:</p>
<ul>
<li>Archna Bhasin, <a href="mailto:bhasina@wcjc.edu" data-link="address">bhasina@wcjc.edu</a></li>
<li>Jennifer Hennigan, <a href="mailto:jah20c@acu.edu" data-link="address">jah20c@acu.edu</a></li>
<li>William Cody, <a href="mailto:wcody@udallas.edu" data-link="address">wcody@udallas.edu</a></li>
</ul>
<h3 id="is-there-a-hotel-group-rate">Is there a hotel group rate?<a class="heading-anchor" aria-label="Link to section: Is there a hotel group rate?" href="#is-there-a-hotel-group-rate">#</a></h3>
<p>The registration fee includes bunk house lodging, Thursday dinner, all meals on Friday and breakfast on Saturday. Please bring your own bedding, towels and toiletries. If you are interested in hotel accommodations, Mt. Lebanon offers double occupancy hotel rooms. A limited number are reserved for our group and will be available on a first come first served basis reserved through the Registration page.</p>
<p>Other hotels in the Cedar Hill area can also be found on the <a href="http://www.hotels.com/" data-link="address">hotels.com</a> website.</p>', '27', 1796688000000, 1796688000000, 1796688000000);--> statement-breakpoint
INSERT OR IGNORE INTO `page` (`slug`, `source`, `title`, `description`, `html`, `render_version`, `published_at`, `created_at`, `updated_at`) VALUES ('registration-2026-fall', '---
title: "Registration Information"
description: "Registration fees, deadlines and answers for the 2026 Fall Meeting of the Texas Branch ASM."
---

The Texas Branch ASM Fall 2026 meeting organized by the Microbiology and Molecular Genetics (MMG) Department of UTHealth Houston will be hosted at the BioScience Research Collaborative by Rice University.

The meeting this year is especially meaningful as we celebrate 85 years of the Texas ASM Branch. Founded in 1941, the Branch has played an important role in advancing microbiology across Texas and supporting generations of scientists and educators. We will also honor Dr. Millicent ("Mimi") Goldschmidt on the occasion of her 100th birthday, recognizing her extraordinary scientific career, dedicated service to ASM, and lasting impact on the Texas microbiology community.

## Meeting Registration

Early Deadline: September 30, 2026

- $25/Saturday Only
- $45/Presenting Student
- $60/Non-presenting Student
- $60/Other (Guest)
- $95/Postdoctoral Fellow
- $130/Faculty

## Abstract Submission

Deadline: September 15, 2026

250 word limit

## Frequently Asked Questions

### What are the presentation formats?

Student oral presentations are 15 minutes. Please prepare a presentation of 8-10 minutes with 5-7 minutes for questions.

Posters should be printed 36 inches high × 48 inches wide.

### What if I am not accepted for an oral presentation?

If you submitted an abstract for an oral presentation, but was not accepted, you will be invited to present a poster in the notification email.

### Are there awards for student presentations?

Yes, there are awards for undergraduate and graduate student oral and poster presentations.

### Who do I contact for help?

You can contact the meeting organizers:

- Heidi Kaplan, [Heidi.B.Kaplan@uth.tmc.edu](mailto:Heidi.B.Kaplan@uth.tmc.edu)
- Anna Konovalova, [Anna.Konovalova@uth.tmc.edu](mailto:Anna.Konovalova@uth.tmc.edu)

### Is there a hotel group rate?

Houston Marriott Medical Center/Museum District

- Address: 6580 Fannin Street, Houston, TX 77030
- Driveway Entrance: 1730 Dryden Road, Houston, TX 77030
- Dates Available: October 14 – October 18, 2026
- Rate: $169.00 per night (King or Double)
- Reservation Deadline: September 23, 2026
- Group Code (King): ASMASMB
- Group Code (Double): ASMASMC

Questions: Larry Wilber, Hotel Administrative Specialist.
', 'Registration Information', 'Registration fees, deadlines and answers for the 2026 Fall Meeting of the Texas Branch ASM.', '<p>The Texas Branch ASM Fall 2026 meeting organized by the Microbiology and Molecular Genetics (MMG) Department of UTHealth Houston will be hosted at the BioScience Research Collaborative by Rice University.</p>
<p>The meeting this year is especially meaningful as we celebrate 85 years of the Texas ASM Branch. Founded in 1941, the Branch has played an important role in advancing microbiology across Texas and supporting generations of scientists and educators. We will also honor Dr. Millicent (“Mimi”) Goldschmidt on the occasion of her 100th birthday, recognizing her extraordinary scientific career, dedicated service to ASM, and lasting impact on the Texas microbiology community.</p>
<h2 id="meeting-registration">Meeting Registration<a class="heading-anchor" aria-label="Link to section: Meeting Registration" href="#meeting-registration">#</a></h2>
<p>Early Deadline: September 30, 2026</p>
<ul>
<li>$25/Saturday Only</li>
<li>$45/Presenting Student</li>
<li>$60/Non-presenting Student</li>
<li>$60/Other (Guest)</li>
<li>$95/Postdoctoral Fellow</li>
<li>$130/Faculty</li>
</ul>
<h2 id="abstract-submission">Abstract Submission<a class="heading-anchor" aria-label="Link to section: Abstract Submission" href="#abstract-submission">#</a></h2>
<p>Deadline: September 15, 2026</p>
<p>250 word limit</p>
<h2 id="frequently-asked-questions">Frequently Asked Questions<a class="heading-anchor" aria-label="Link to section: Frequently Asked Questions" href="#frequently-asked-questions">#</a></h2>
<h3 id="what-are-the-presentation-formats">What are the presentation formats?<a class="heading-anchor" aria-label="Link to section: What are the presentation formats?" href="#what-are-the-presentation-formats">#</a></h3>
<p>Student oral presentations are 15 minutes. Please prepare a presentation of 8-10 minutes with 5-7 minutes for questions.</p>
<p>Posters should be printed 36 inches high × 48 inches wide.</p>
<h3 id="what-if-i-am-not-accepted-for-an-oral-presentation">What if I am not accepted for an oral presentation?<a class="heading-anchor" aria-label="Link to section: What if I am not accepted for an oral presentation?" href="#what-if-i-am-not-accepted-for-an-oral-presentation">#</a></h3>
<p>If you submitted an abstract for an oral presentation, but was not accepted, you will be invited to present a poster in the notification email.</p>
<h3 id="are-there-awards-for-student-presentations">Are there awards for student presentations?<a class="heading-anchor" aria-label="Link to section: Are there awards for student presentations?" href="#are-there-awards-for-student-presentations">#</a></h3>
<p>Yes, there are awards for undergraduate and graduate student oral and poster presentations.</p>
<h3 id="who-do-i-contact-for-help">Who do I contact for help?<a class="heading-anchor" aria-label="Link to section: Who do I contact for help?" href="#who-do-i-contact-for-help">#</a></h3>
<p>You can contact the meeting organizers:</p>
<ul>
<li>Heidi Kaplan, <a href="mailto:Heidi.B.Kaplan@uth.tmc.edu" data-link="address">Heidi.B.Kaplan@uth.tmc.edu</a></li>
<li>Anna Konovalova, <a href="mailto:Anna.Konovalova@uth.tmc.edu" data-link="address">Anna.Konovalova@uth.tmc.edu</a></li>
</ul>
<h3 id="is-there-a-hotel-group-rate">Is there a hotel group rate?<a class="heading-anchor" aria-label="Link to section: Is there a hotel group rate?" href="#is-there-a-hotel-group-rate">#</a></h3>
<p>Houston Marriott Medical Center/Museum District</p>
<ul>
<li>Address: 6580 Fannin Street, Houston, TX 77030</li>
<li>Driveway Entrance: 1730 Dryden Road, Houston, TX 77030</li>
<li>Dates Available: October 14 – October 18, 2026</li>
<li>Rate: $169.00 per night (King or Double)</li>
<li>Reservation Deadline: September 23, 2026</li>
<li>Group Code (King): ASMASMB</li>
<li>Group Code (Double): ASMASMC</li>
</ul>
<p>Questions: Larry Wilber, Hotel Administrative Specialist.</p>', '27', 1796688000000, 1796688000000, 1796688000000);
