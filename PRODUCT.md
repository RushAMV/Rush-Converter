# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users
The two developers and their friends. They are already in a Telegram chat on their phone, have a YouTube link copied, and want the audio as an MP3. They know what the tool does; nobody needs to be sold on it.

## Product Purpose
Rush Converter turns a YouTube link into an MP3 delivered to the user's Telegram chat. Success is pasting a link, starting the conversion and getting back to the chat with the file, with no confusion about what is happening.

## Positioning
A private tool that lives inside Telegram: the link goes in and the finished file arrives in the same chat, with no download site in between.

## Operating Context
- Opens as a Telegram Mini App from a keyboard button in the bot chat, mostly on phones. It also loads in a normal browser for development.
- Frontend: `webapp/`, plain HTML, CSS and JS with no build step, served by `python -m http.server`. Confirmed by the user; the start scripts depend on it.
- Backend: `bot.py`, owned by the other developer. UI work does not edit it.

## Capabilities and Constraints
- Works today: YouTube link validation, paste from clipboard, sending `{ url }` through `Telegram.WebApp.sendData`. That call closes the Mini App.
- Fixed by the backend: MP3 output, 128 kbps, 15 minutes maximum, 45 MB maximum.
- The bot currently answers only its owner. Opening it to friends is a backend change.
- Not available yet: progress, history and settings from the backend. The user approved designing these now with clearly marked sample data, to be replaced by an API.
- Undecided: the final API shape and which settings the backend will support.

## Brand Commitments
- Name: Rush Converter.
- User constraints: no gradients or glows, except the Heatwave background the user chose; no black paired with yellow or orange; no dark teal backgrounds.

## Evidence on Hand
No real conversion history, usage numbers or testimonials exist. Do not present sample tracks as real activity.

## Product Principles
- The link field and the convert action come first.
- Never show a state the backend has not reported; sample states are labelled.
- Say plainly where the file will arrive.
- Keep the page and the bot separable, so both developers can work at once.
