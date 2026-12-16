// What the Branch's own printed histories say about its past, as a short story and a dated list. Every line is read from a
// document in the History archive and names it, so a reader can check it. Nothing here is a number the site counts itself
// (the History page does that from the database). Facts the printed sources disagree on are left out, not picked between.
// Safe on both sides of the server boundary.

export interface Source {
  title: string;
  href: string;
}

const BRIEF_1974: Source = {
  title: "A Brief History of the Texas Branch (1974)",
  href: "/archives/a-brief-history-of-the-texas-branch-1974",
};
const ARTICLE_1981: Source = {
  title: "History of Microbiology in Texas (1981)",
  href: "/archives/history-of-microbiology-in-texas-1981",
};
const SPRING_1984: Source = {
  title: "Spring 1984 newsletter",
  href: "/newsletters/spring-1984-newsletter",
};
const FALL_1984: Source = {
  title: "Fall 1984 newsletter",
  href: "/newsletters/fall-1984-newsletter",
};

export const STORY: Array<{ id: string; heading: string; paragraphs: string[]; source: Source }> = [
  {
    id: "founding",
    heading: "How the Branch began",
    paragraphs: [
      "The Texas Branch of the Society of American Bacteriologists, now the American Society for Microbiology, was organized at a meeting in Austin on April 24, 1941. Dr. I. M. Lewis of The University of Texas and Dr. Sidney W. Bohls of the State Department of Health called the meeting. Thirty-nine bacteriologists from around the state came, and twenty-three national members signed the petition for a Branch.",
      "They elected I. M. Lewis president, S. W. Bohls vice president, Gordon Worley secretary and Eula B. M. Cook treasurer. The Branch held its first scientific meeting in Austin on November 1, 1941. Twelve papers were given, and the banquet cost $1.",
    ],
    source: BRIEF_1974,
  },
  {
    id: "growth",
    heading: "How it grew",
    paragraphs: [
      "The Branch had about 50 members in 1941, from five or six Texas cities. By 1974 it had 640 members from 58 cities in 20 states and 3 other countries, and 33 sustaining members whose dues help pay for lectures, student meeting expenses and awards.",
      "Meetings were held twice a year. For the first 15 years one was in Austin and the other elsewhere in Texas. As more universities and medical schools started programs, hosting spread to Galveston, Houston, Dallas, Fort Worth, San Antonio, Denton, El Paso, Arlington, College Station and Corpus Christi.",
    ],
    source: ARTICLE_1981,
  },
  {
    id: "students",
    heading: "Lectures and student awards",
    paragraphs: [
      "The I. M. Lewis Lecture began in 1948 with a talk by Jacques Bronfenbrenner at the Spring meeting in Houston. Dr. Lewis never presented a paper at a Branch meeting himself. He encouraged his students to, and the Branch has kept that habit with awards for student papers: the O. B. Williams Award in general microbiology, set up in 1961, and the S. Edward Sulkin Award in medical microbiology, set up in the Spring of 1974.",
    ],
    source: BRIEF_1974,
  },
];

export interface Milestone {
  year: number;
  text: string;
  source: Source;
}

export const MILESTONES: Milestone[] = [
  {
    year: 1941,
    text: "The Branch is organized in Austin on April 24. The first scientific meeting follows there on November 1.",
    source: BRIEF_1974,
  },
  {
    year: 1948,
    text: "First I. M. Lewis Lecture, given by Jacques Bronfenbrenner at the Spring meeting in Houston.",
    source: BRIEF_1974,
  },
  {
    year: 1956,
    text: "The Branch hosts the national ASM annual meeting in Houston, the first held in the Southwest. More than 1,500 scientists attend.",
    source: BRIEF_1974,
  },
  {
    year: 1961,
    text: "The O. B. Williams Award for student papers in general microbiology is set up.",
    source: BRIEF_1974,
  },
  {
    year: 1963,
    text: "A joint meeting with the Mexican Branch in Guadalajara. Thirty-seven Texas Branch members attend and present 16 papers.",
    source: BRIEF_1974,
  },
  {
    year: 1966,
    text: "The Branch's 25th anniversary meeting in San Antonio, where Eula Belle Cook presents The Silver Years and a display of the 1941 charter letters.",
    source: BRIEF_1974,
  },
  {
    year: 1969,
    text: "I. M. Lewis Lectures begin to alternate with speakers from the American Foundation for Microbiology.",
    source: BRIEF_1974,
  },
  {
    year: 1972,
    text: "The Distinguished Service Award is created and first given at the El Paso meeting, held jointly with Arizona and New Mexico, to V. T. Schuhardt.",
    source: BRIEF_1974,
  },
  {
    year: 1974,
    text: "The S. Edward Sulkin Award is set up. The Branch has 640 members.",
    source: BRIEF_1974,
  },
  {
    year: 1983,
    text: "185 people register for the Fall meeting at College Station on October 1. The Branch has 956 members in September.",
    source: SPRING_1984,
  },
  {
    year: 1984,
    text: "ASM approves a Texas Branch student chapter at the University of Texas at El Paso.",
    source: FALL_1984,
  },
];
