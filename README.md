# Doors Open

Doors Open helps meetup and campus-event organizers decide how many check-in desks to staff. Shape the arrival curve for a specific event, schedule an extra desk for the busiest part of the rush, and share an exact scenario with your crew.

![Doors Open comparing a custom arrival curve and a temporary surge desk against a permanent staffing plan.](preview.png)

## Try it

1. Open the [live demo](https://doors-open.synapsoullabs.tech/) or download the project and open `index.html` in a modern browser. The app requires no account.
2. Start with Meetup, Conference, or Workshop, or set the turnout, arrival window, check-in time, and wait target. Choose a preset arrival pattern or use **Custom** to shift guests between six time blocks.
3. Compare two permanent staffing plans. Turn on **Surge desk** to test one additional volunteer during a timed shift for Plan B.
4. Play or scrub the queue replay, switch to **Wait times** to compare arrival periods, or turn on **Stress test** to model a busier day.
5. Use **Share scenario** for a link that restores the active setup, or **Crew brief** for a text download. Scenario data lives in the link fragment and in the local browser.

The built-in example simulates 240 guests, with 60% arriving in the first nine minutes. At a typical check-in time of 24 seconds, moving from two desks to four reduces the modeled 90th-percentile wait from **19.4 to 4.7 minutes**. The busy-day version needs **six desks** to meet the same five-minute target.

## The model

- One first-come, first-served queue feeds all desks. A guest starts service as soon as the next desk is free.
- Early and late rush patterns concentrate 60% of guests into the first or last 30% of the arrival window. The steady pattern spaces arrivals evenly.
- A fixed seed assigns repeatable check-in durations between roughly 65% and 135% of the typical time. Both plans use the same arrivals and durations.
- The 90th percentile (P90) is the wait that at least 90% of simulated guests experience or beat. The chart calculates it within each arrival interval. Staffing is based on P90 across the entire event and searches one to twelve desks.
- Queue counts come from exact arrival and service-start timestamps. The curve samples those counts for display, and includes each plan’s exact peak. The stress test adds 20% more guests, rounded up, and increases service times by 25%.
- A surge desk starts service only during its planned shift and completes any check-in it has already started. Its impact compares Plan B with the same permanent desk count and the same guests. The staffing estimate continues to count permanent desks.

These are planning estimates based on synthetic guest behavior. The model assumes desks stay open and serve at the same speed throughout the window. Settings are saved in the browser when local storage is available. The app makes no network requests.

## Design

The interface draws on event-night photography and gives queue data the visual hierarchy of a venue operations dashboard. The app uses browser-native animation, touch-friendly controls, and reduced-motion support. [Watermelon UI](https://registry.watermelon.sh/) · [Motion](https://motion.dev/docs/animate) · [Haikei](https://haikei.app/generators/)

On phones, the bottom shortcuts jump between the forecast and event setup. Queue playback redraws only the moving playhead over the chart. If reduced motion is enabled, the interface skips decorative motion and replay advances in discrete steps.

The venue photograph was generated with the built-in ImageGen tool from a prompt for a candid evening tech meetup check-in in urban India, with warm coral and amber lighting, an orange doorway, and dark space for the heading. Space Grotesk is bundled under the SIL Open Font License. [Space Grotesk](https://fonts.google.com/specimen/Space+Grotesk)
