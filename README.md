# Doors Open

Doors Open helps meetup and campus-event organizers decide how many check-in desks to staff. Replay the rush, compare two plans using the same simulated guests, and test whether your staffing holds up on a busier day.

![Doors Open replaying the queue for a two-desk plan and a four-desk plan for 240 guests.](preview.png)

## Try it

1. Download the project and open `index.html` in a modern browser. The app works offline and requires no install or account.
2. Set the expected turnout, arrival window, check-in time, and wait target. Pick an arrival pattern and set each plan’s desk count.
3. Select **Play rush** or scrub the timeline to see exactly how many guests are waiting at a given moment. Switch to **Wait times** to compare waits by arrival period.
4. Turn on **Stress test** to model a busier day, then use **Download crew brief** to share the active scenario with volunteers.

The built-in example simulates 240 guests, with 60% arriving in the first nine minutes. At a typical check-in time of 24 seconds, moving from two desks to four reduces the modeled 90th-percentile wait from **19.4 to 4.7 minutes**. The busy-day version needs **six desks** to meet the same five-minute target.

## The model

- One first-come, first-served queue feeds all desks. A guest starts service as soon as the next desk is free.
- Early and late rush patterns concentrate 60% of guests into the first or last 30% of the arrival window. The steady pattern spaces arrivals evenly.
- A fixed seed assigns repeatable check-in durations between roughly 65% and 135% of the typical time. Both plans use the same arrivals and durations.
- The 90th percentile (P90) is the wait that at least 90% of simulated guests experience or beat. The chart calculates it within each arrival interval. Staffing is based on P90 across the entire event and searches one to twelve desks.
- Queue counts come from exact arrival and service-start timestamps. The curve samples those counts for display, and includes each plan’s exact peak. The stress test adds 20% more guests, rounded up, and increases service times by 25%.

These are planning estimates based on synthetic guest behavior. The model assumes desks stay open and serve at the same speed throughout the window. Settings are saved in the browser when local storage is available. The app makes no network requests.

## Design

Original interface inspired by the component craft of Watermelon UI, the responsive transitions of Motion, and the organic layers of Haikei. The app uses browser-native animation, touch-friendly controls, and reduced-motion support. [Watermelon UI](https://registry.watermelon.sh/) · [Motion](https://motion.dev/docs/animate) · [Haikei](https://haikei.app/generators/)
