import documentList from "~/styles/document-list.css?url";
import homeStyles from "~/styles/home-officers.css?url";

/** The stylesheets of a page that shows a list of documents: a route exports it as its `links`. */
export const documentListLinks = () => [
  { rel: "stylesheet", href: documentList },
  { rel: "stylesheet", href: homeStyles },
];
