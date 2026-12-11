# Schools

The school list is the `institution` table: every school by its current name, with its city and the email domains
that say someone works or studies there. Another way a school is written (an abbreviation, a misspelling, a former
name) is an `institution_alias` beside the current name; the admin keeps both at `/admin/people/schools`.

- **Matching people.** A printed affiliation is read down to its school by the list (`people-institutions.ts`): the
  part naming the institution, kept with the part after a comma only when the two are a school on the list, so a city
  is never taken for a campus; else a school on the list printed anywhere in the line; else the school of one of the
  person's email addresses. Former names and spellings read as the current school, so a member who printed
  "Texas A&M University-Commerce" in 2019 and "East Texas A&M University" in 2026 is one person.
- **History.** Records keep the text as printed. An officer at "University of Texas Health Science Center at Tyler"
  in 2015 stays printed that way.
- **Pickers.** The affiliation autocomplete offers current names only; typing a former name or an abbreviation finds
  the current school, and a submitted abstract never adds a former name to the list.

## Former names (migration 0093)

| Former name                                                                             | Current name                          | Last year | Source                                                                                                                                                                          |
| --------------------------------------------------------------------------------------- | ------------------------------------- | --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| University of Texas Health Science Center at San Antonio                                | University of Texas at San Antonio    | 2025      | [UT San Antonio](https://news.uthscsa.edu/utsa-and-ut-health-san-antonio-complete-merger-to-become-the-university-of-texas-at-san-antonio/)                                     |
| University of Texas Health Science Center at Tyler                                      | University of Texas at Tyler          | 2020      | [UT System](https://utsystem.edu/news/2020/12/09/statement-university-of-texas-system-merger-of-ut-tyler-and-ut-health-science-center-at-tyler)                                 |
| Texas A&M University-Commerce; East Texas State University (to 1996)                    | East Texas A&M University             | 2024      | [Texas A&M System](https://news.tamus.edu/texas-am-university-system-board-of-regents-approves-name-change-for-texas-am-university-commerce/)                                   |
| University of Texas-Pan American; University of Texas at Brownsville                    | University of Texas Rio Grande Valley | 2015      | [UT System](https://www.utsystem.edu/news/2016/08/29/utrgv-stellar-start-historic-first-year)                                                                                   |
| Houston Baptist University                                                              | Houston Christian University          | 2022      | [HCU](https://hc.edu/news-and-events/2022/12/16/its-official-houston-christian-university/)                                                                                     |
| Southwest Texas State University (to 2003); Texas State University-San Marcos (to 2013) | Texas State University                | 2013      | [Texas State](https://www.txst.edu/about/history-traditions/names.html)                                                                                                         |
| Dallas County Community College District and its seven colleges                         | Dallas College                        | 2020      | [Dallas College](https://www.dallascollege.edu/about/history/pages/default.aspx)                                                                                                |
| University of Houston-Victoria                                                          | Texas A&M University-Victoria         | 2025      | [Texas A&M System](https://news.tamus.edu/texas-amvictoria-officially-joins-the-texas-am-university-system)                                                                     |
| University of North Texas Health Science Center                                         | UNT Health Fort Worth                 | 2025      | [UNT Health Fort Worth](https://www.unthealth.edu/newsroom/story/the-university-of-north-texas-health-science-center-updates-brand-name-and-logo-to-unt-health-fort-worth.html) |
| Texas A&M Health Science Center                                                         | Texas A&M University                  | 2013      | [Texas A&M Health](https://health.tamu.edu/about/history.html)                                                                                                                  |
