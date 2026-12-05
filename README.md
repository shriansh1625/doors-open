# Doors Open

Plan your event’s check-in before the first guest arrives. Doors Open guides you through four short steps, compares two staffing plans, and tells you how many volunteers to schedule and when to expect the longest line.

**[Open the live planner ↗](https://doors-open.synapsoullabs.tech/)** · Works on phones and desktops · No account required

![The first Doors Open question asks for the expected turnout and arrival window.](preview.png)

## Try the 240-guest meetup

Open **Try a sample event** and choose **Meetup**. Keep the presets as you go through **Guests → Arrivals → Check-in → Staffing**, then select **See my check-in plan**.

In this example, 60% of guests arrive in the first nine minutes, and each check-in typically takes 24 seconds. The goal is for at least 9 in 10 guests to wait five minutes or less.

| Modeled outcome | Plan A · 2 desks | Plan B · 4 desks |
| --- | ---: | ---: |
| 90th-percentile wait (P90) | 19.4 min | 4.7 min |
| Largest number of people waiting | 99 | 55 |

The report recommends **four desks** for this scenario. It also tells you to expect the longest line about **nine minutes after doors open** with that plan. Turn on **Stress test** to see why the same wait target calls for **six desks** when more guests arrive and check-in slows down.

## Plan your own event

1. **Describe the crowd.** Enter turnout and the arrival window, then choose an early rush, a steady flow, a late rush, or a custom six-block arrival pattern.
2. **Compare staffing.** Set a typical check-in time and a wait target. Compare two desk counts, give Plan B a timed surge desk, or test what happens with 20% more guests and 25% longer check-ins.
3. **Review the recommendation.** See how many volunteers to assign, when the line is expected to peak, and what changes between plans. Open **Explore the forecast and replay** to see how the queue builds and clears.
4. **Brief the crew.** Download a plain-text **Crew brief** or use **Share scenario** to send a link that reopens the same setup.

## How the simulation works

Both plans serve the same simulated guests in one first-come, first-served line. Each desk uses one volunteer. A fixed seed varies individual check-in times around the typical time so the comparison is repeatable. A surge desk accepts new guests during its scheduled shift and finishes any check-in already underway.

The recommendation searches for the fewest permanent desks, from one to twelve, that meet the event-wide wait target. It uses the 90th-percentile wait (P90). At least 9 in 10 simulated guests wait that long or less. Arrival and service assumptions determine the results, so use them as estimates when planning staffing.

## Run locally

```bash
git clone https://github.com/shriansh1625/doors-open.git
cd doors-open
```

Open `index.html` in a modern browser. The app runs offline with the included files and requires no build step, server, or API key. It saves progress on your device when browser storage is available and puts shared scenarios in the link fragment.

## Design credits

The guided interface uses browser-native transitions, touch-friendly controls, and reduced-motion support. Design references include [Watermelon UI](https://registry.watermelon.sh/), [Motion](https://motion.dev/docs/animate), and [Haikei](https://haikei.app/generators/).

The venue artwork was generated with ImageGen. Space Grotesk is bundled under the [SIL Open Font License](FONT-LICENSE.txt).
