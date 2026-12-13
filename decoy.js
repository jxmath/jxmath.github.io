// Crawlers and automated browsers stay on this page; everyone else is sent to the app.
(() => {
  const botPattern = /bot|crawl|spider|slurp|lighthouse|headless|preview|scan|filter/i;
  const isBot = navigator.webdriver || botPattern.test(navigator.userAgent) || !navigator.language;
  if (!isBot) location.replace("app/");
})();
