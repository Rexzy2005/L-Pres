const assert = require("node:assert/strict");

// Check the rendered site, including utility styles and generated content. Synthetic
// fixtures only: a user's own text is never rewritten to match our editorial rules.
async function checkSiteStyles(page, context = "") {
  const failures = await page.evaluate(() => {
    const issues = new Set();
    const transparent = color => color === "transparent" || /rgba\([^)]*, 0\)|\/ 0\)/.test(color);
    if (document.body.innerText.includes("\u2014")) issues.add("em dash in page text");
    for (const el of document.querySelectorAll("body, body *")) {
      if (!el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
      const rect = el.getBoundingClientRect();
      if (!rect.width || !rect.height) continue;
      const label = [el.tagName, ...el.classList].join(".");
      if (el.matches(":placeholder-shown") && el.placeholder?.includes("\u2014")) issues.add(label + " placeholder");
      for (const pseudo of ["", "::before", "::after"]) {
        const style = getComputedStyle(el, pseudo || null);
        if (pseudo && (["none", "normal"].includes(style.content) || style.display === "none" || style.opacity === "0")) continue;
        if (style.content.includes("\u2014")) issues.add(label + pseudo + " content");
        // Keep native control affordances, keyboard focus and functional SVG strokes.
        if (el.matches(":focus-visible")) continue;
        if (el.matches('input[type="radio"],input[type="checkbox"]') && style.appearance !== "none") continue;
        for (const side of ["Top", "Right", "Bottom", "Left"]) {
          const key = "border" + side;
          if (parseFloat(style[key + "Width"]) > 0 && !transparent(style[key + "Color"])) issues.add(label + pseudo + " " + key);
        }
        if (parseFloat(style.outlineWidth) > 0 && !transparent(style.outlineColor)) issues.add(label + pseudo + " outline");
        for (const shadow of style.boxShadow.split(/,(?![^(]*\))/)) {
          if (transparent(shadow)) continue;
          const [x, y, blur = 0, spread = 0] = (shadow.match(/-?[\d.]+px/g) || []).map(parseFloat);
          const size = Math.max(Math.abs(x), Math.abs(y), spread);
          if (blur === 0 && size > 0 && size <= 3 && spread >= 0) issues.add(label + pseudo + " " + shadow);
        }
      }
    }
    return [...issues];
  });
  assert.deepEqual(failures, [], [context, new URL(page.url()).pathname, page.viewportSize().width + "px:", ...failures].join(" "));
}

module.exports = { checkSiteStyles };
