# Backseat Driver

Advent of AI Slop, 14 December 2026: a racing game you drive entirely with your voice. A low-poly 3D car laps an
island ring track; the microphone is the only control. Say **"gas"**, **"brake"**, **"stop"**, **"left"**,
**"right"**, **"straight"**, **"boost"** or **"restart"**. Best lap is kept in your browser.

Works in Chrome or Edge (the Web Speech API); anything else gets a polite notice instead of a car.

## Sources

- [three.js](https://threejs.org/) (via npm) — the only dependency. The track, car, trees and mountains are all
  simple geometry built in code, no downloaded models.
- No external pictures, sounds or data. The countdown ("Three… Two… One… Go!") uses the browser's built-in speech
  synthesis; the preview picture is a screenshot of the page itself.

## How it was made

- Model: `llama.cpp/swift-qwen4-35b-a3b`
- Agent: omp (terminal coding agent), one session
- Tokens: not measured by the agent