---
name: Rush Converter
description: Clear glass over heat waves, with one shape that animates the whole conversion
colors:
  accent: "#3a45e6"
  accent-hover: "#2b35c9"
  accent-soft: "#a9b0ff"
  tint: "#dcdffb"
  ground: "#eef0f8"
  ink: "#191b33"
  ink-soft: "#505472"
  alert: "#a8163a"
  cover-pink: "#ffb3cb"
  cover-periwinkle: "#aab4ff"
  cover-mint: "#bfe6d3"
typography:
  headline: { fontFamily: "Onest, Kantumruy Pro, system-ui, sans-serif", fontSize: "1.375rem", fontWeight: 700, lineHeight: 1.35, letterSpacing: "-0.015em" }
  title: { fontFamily: "Onest, Kantumruy Pro, system-ui, sans-serif", fontSize: "1.1875rem", fontWeight: 700, lineHeight: 1.5, letterSpacing: "-0.01em" }
  body: { fontFamily: "Onest, Kantumruy Pro, system-ui, sans-serif", fontSize: "1rem", fontWeight: 400, lineHeight: 1.5 }
  label: { fontFamily: "Onest, Kantumruy Pro, system-ui, sans-serif", fontSize: "0.8125rem", fontWeight: 600, lineHeight: 1.5 }
rounded:
  control: "18px"
  panel: "24px"
  pill: "999px"
spacing:
  inset: "20px"
  stack: "16px"
  stack-wide: "24px"
components:
  button-primary: { backgroundColor: "{colors.accent}", textColor: "#ffffff", rounded: "{rounded.control}", height: "56px" }
  button-primary-hover: { backgroundColor: "{colors.accent-hover}" }
  button-quiet: { backgroundColor: "{colors.tint}", textColor: "{colors.ink}", rounded: "14px", height: "44px" }
---

# Design System: Rush Converter

## Overview

**Creative North Star: "One Shape, Start to Finish"**

Clear glass panels sit over slow heat waves, and one shape carries the conversion: sound-wave bars close into a disc, fill with the real percentage, slice back into a wave and finish as a check. Controls stay familiar; the glass and the motion carry the personality.

## Colors

Light values are in the frontmatter. `webapp/style.css` redefines the same variables under `[data-theme="dark"]`.

- **Accent:** the main button, the animation, the current tab.
- **Heat (`--heat`):** the background waves, coolest to hottest. Pale in the light theme, deep in the dark one, so text stays readable on every wave.
- **Covers:** the small file covers.
- **Alert:** errors and failed files.

**The Clear Glass Rule.** Panels are clear glass: 35-40% fill and a 1.5px blur, so the waves stay visible. Only the navbar is frosted, because lists scroll under it.

## Typography

Onest carries everything, with Kantumruy Pro for Khmer titles.

## Layout

One column with 16px side margins on phones, with the navbar floating at the bottom. From 860px the navbar moves to the top centre and Convert becomes two columns inside a 1040px container.

## Elevation & Depth

Glass is a 35-40% fill with a 1.5px blur, a 1px light edge, a bright inner line along the top and a soft offset shadow. The navbar uses an 18px blur. It turns solid when the device asks for less transparency or cannot blur.

## Shapes

Panels use 24px corners, controls 18px. The navbar and its highlight are full pills.

## Components

- **Navbar:** floating glass pill. The highlight slides to the current tab.
- **Choice:** joined options with the same sliding highlight; unavailable ones are struck through.
- **Background:** `webapp/heatwave.js`, a plain JS version of Heatwave from React Bits. It sends out a pulse when a conversion starts and when the file arrives.
- **Player:** the animation on top, with the link form and the job text swapping below it.
- **File row:** a small cover generated from the title, then title, details and one action.
- **Theme switch:** the new theme spreads in a circle from the pressed option.

**The One Shape Rule.** The conversion animation is a single shape that changes form. Do not add a second loader or progress bar. See `webapp/motion.js`.

## Do's and Don'ts

### Do:
- Do check text contrast against every colour in `--heat` before changing them.
- Do move everything with the same glide easing, with no bounce.
- Do label sample data until the backend sends real data.
- Do keep touch targets at least 44px tall.

### Don't:
- Don't add gradients or glows to the interface. The Heatwave background is the one exception.
- Don't pair black with yellow or orange, or use dark teal backgrounds.
- Don't put one glass panel inside another.
- Don't animate without a reduced-motion version.
