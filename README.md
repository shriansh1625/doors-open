# Doors Open

Doors Open guides meetup and campus-event organizers from a few practical questions to a check-in plan. Enter your turnout, arrival pattern, check-in speed, and staffing options. Get a recommendation in plain language, with the forecast and replay available for a closer look.

![Doors Open guides the organizer through the first question about guest turnout and the arrival window.](preview.png)

## Try it

1. Open the [live demo](https://doors-open.synapsoullabs.tech/) or download the project and open `index.html` in a modern browser. The app requires no account.
2. Enter the expected guests and arrival window, or choose a sample event. In the next step, pick an arrival pattern or use **Custom** to shape six time blocks.
3. Enter the typical check-in time and the wait target for 9 in 10 guests. Compare two staffing plans, with an optional timed surge desk and busy-day stress test.
4. Read the recommended staffing, the forecasted peak, and the difference between the plans. Expand **Explore the forecast and replay** for charts and the detailed comparison.
5. Use **Edit answers** to revise the setup, **Share scenario** to open the same report on another device, or **Crew brief** to download a text plan. Scenario data lives in the link fragment and in the local browser.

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

The progress steps let you revisit completed questions, and the planner remembers your place on the device. Queue playback redraws only the moving playhead over the chart. If reduced motion is enabled, the interface skips decorative motion and replay advances in discrete steps.

The venue photograph was generated with the built-in ImageGen tool from a prompt for a candid evening tech meetup check-in in urban India, with warm coral and amber lighting, an orange doorway, and dark space for the heading. Space Grotesk is bundled under the SIL Open Font License. [Space Grotesk](https://fonts.google.com/specimen/Space+Grotesk)
