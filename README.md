# Body

[Open Body](https://mihaistancu.github.io/body/) to explore simulated balance and muscle activation in a live, browser-based physics model. The simulation runs locally.

## Run locally

Use Node.js 24 and run `npm ci`, then `npm run dev`. Open the URL printed by Vite. Keep the server running while using that URL. If the browser reports a refused connection, restart the server with `npm run dev` and reopen the printed URL. Run `npm run build` to generate the static site in `dist/`. Serve the contents of that directory over HTTPS or localhost with WebGL 2 enabled. The build uses relative asset URLs so it also works under a GitHub Pages project path such as `/body/`. Include the generated `.nojekyll` file and the complete `rig/` directory when publishing.

## Explore the model

Choose English, Français or Română in the header. The app starts in a supported browser language and remembers your selection. Pose and muscle searches also accept English names and omit accents. Switching languages keeps the current simulation running.

- Start in Mountain. Use the eye beside **Joint controls** to show joint markers. Drag a marker or use the joint selector and sliders to edit a target.
- **Model settings → Show all poses** includes all 125 presets, their hold results and any poses saved in this browser. The public site defaults to the 102 presets with recorded 90-second holds.
- **Model settings → Show balance panel** displays live drift, sway and support readings. Both settings default to on during development. Your browser remembers each choice.
- Drag the background to orbit. Switch to the hand tool to pan. Scroll to zoom. Click a visible structure for its name. Hover over a ranked group to see it through the surrounding tissue.
- Sliders and joint handles stop at contact. A message identifies the two parts involved. Move away from contact or adjust another joint to continue. A saved pose that fails the current collision check stays in storage and cannot replace the current pose.
- Use **Layers → Fade inactive tissue** to see deeper active muscles. By default, groups at or above 5% stay opaque and the outer layer of remaining tissue is blended at 38% opacity. Change either setting or disable fading. The skeleton has its own visibility switch. Gray can mean low demand or tissue outside the calculation.
- Change body mass or add equal hand weights under Model settings. Try a biceps curl with 0 kg and then 5 kg in each hand.
- Search the pose menu by English name, Sanskrit name or alias such as “Warrior 2”. Filter by category and use the arrow keys to browse. Save pose stores angles and loads in this browser.
- Selecting a pose starts a new hold. Use **Fit model to view** to recenter after a close-up.

## Physics mode (experimental)

Click a muscle to inspect activation, tension, change in length and estimated stress. Low, Moderate and High divide the simulated activation scale into thirds. These are display labels, not measurements of human effort.

The [hold controller](src/pose-hold.js) runs with assistance disabled. A recorded hold describes a finite simulation under reference conditions. A pose may still drift later or fail after edits.

- **Model settings** changes gravitational acceleration and friction. Optional yielding increases the passive rest length under sustained stretch until reset. Changing mass or hand weights rebuilds the body at the requested pose and clears momentum and permanent set.

[MuJoCo](https://github.com/google-deepmind/mujoco) runs locally through WebAssembly. The [body model](src/physical-model.js) has a free pelvis, articulated segments, inertial loads at each hand, joint limits, convex floor contact shapes sampled from the skin and spheres for self-contact. Contact geometry approximates the rendered surface. Neighboring segments share tissue and are excluded from some collision pairs. Small gaps, sliding and intersections remain possible.

The [transition controller](src/goals.js) is retained for experiments. The public pose picker starts each hold independently.

[Muscle recruitment](src/muscle-drive.js) uses the instantaneous moment arms of 200 tensile paths through the rig’s attachment and intermediate points. A bounded least-squares solve distributes requested torque over paths. Activation builds and decays over time. Length, speed, elasticity and optional plastic set affect the tension applied back to the bones. The color map shows activation, excluding passive force and assist motors. Nominal stress is tension divided by estimated mean area (resting mesh volume divided by reference path length) where available. The visible tissue follows the skeleton through skinning. The model has no volumetric tissue deformation or detailed contact between muscle fibers. Strength, inertia and material parameters are illustrative. These estimates have no clinical validation.

### Handstand

The fitted start aligns the shoulders and palms and balances joint moments with bounded muscle activation. The [local feedback controller](src/muscle-feedback.js) uses joint and root positions, velocities and muscle activation every 20 ms. It changes excitation only. The physics engine computes floor forces and all motion. This is a hold from a fitted start. Entry, large disturbances and human endurance are unverified.

Reproduce the 90-second check with `node --test --test-name-pattern=Handstand test/live-balance.test.js`. For offline refitting, `node training/fit-handstand.js` starts from the saved one-second seed, solves for symmetric posture and activation, and fits a linear quadratic regulator to local simulations. Its output in `test-results/equilibrium/handstand-candidate.json` requires independent replay before use. The contact estimate is specific to the reference mass and floor.

### Airplane

The fitted start uses the left heel, forefoot and big toe. The raised leg and head stay near their original lateral alignment. Whole-body muscle feedback runs at 50 Hz. The experimental model allows separate control of regions along the existing erector spinae and deep spinal paths. Each section retains the original capacity at the joints it crosses and has its own reference length. This changes muscle coordination and strain estimates. It has only been checked in simulation. Eighteen muscle paths exceeded 95% activation during the hold.

## Neural prediction experiments

The experimental neural predictor is available in the training code. The current interface uses the pose hold controller.

See the [training plan, metrics and limitations](training/README.md). Run `npm run train` to regenerate the weights, then `npm run audit:motion` for six separate comparisons.

## Earlier Guided mode experiments (outside the current interface)

The [motion planner](src/motion.js) checks for self-contact and shifts weight between supports. The [step planner](src/steps.js) sets fixed floor targets for heels, forefeet and palms. It can use the hands to support a wide step, or route through Mountain or Downward-Facing Dog. A foot can roll about a planted point. An [inverse kinematics solver](src/plant.js) adjusts the joints to meet the targets while keeping the center of mass over the supports. [Floor placement](src/floor.js) samples the visible anatomy to keep the figure grounded.

The planner checks for drift at keyframes and midpoints, allowing 6 mm of error at a supporting pivot. The visible surface can differ slightly from those landmarks. When checks fail, the planner tries replacement steps. It can follow [intermediate positions](src/approaches.js) in either direction and recalculates the path with the selected load. If it cannot find a continuous path, the figure stays at the start. Each frame estimates balance and muscle demand as a static hold with an assumed friction coefficient of 0.65. The calculation omits acceleration and momentum.

## Pose coverage

The [library](src/library.js) includes the 92 posture entries from the [Yoga Journal A–Z guide](https://www.yogajournal.com/pose-finder/pose-finder?scope=anon) plus 30 other poses and variations. Three additional exercise presets are separate. Yoga traditions have different repertoires and naming conventions. These 122 static approximations do not exhaust all variations. Left and right variants are not counted separately.

Poses are hand-authored joint configurations. The list supplies names and a scope for coverage. Some angles for plank, bridge, splits, downward dog and handstand use the rig's CC BY example motion data as a starting point. The rig cannot reproduce every extreme range, grip or leg crossing. In particular, advanced binds, Lotus, arm balances and inversions can show gaps, tissue overlap or imperfect floor contact.

## Guided calculations

The library provides angles to [pose.js](src/pose.js). The solver receives the posed joint transforms and loads. It never uses the preset name or the model's example activation annotations.

1. Forward kinematics rotates the rig, distributing spine and neck changes along their chains. The rig drives shoulder blade motion and blends tissue around joints.
2. [mechanics.js](src/mechanics.js) evaluates gravity at the transformed mass centers of 16 body segments and each loaded palm. The defaults are 70 kg, empty hands and 9.81 m/s².
3. The [balance solver](src/balance.js) adjusts the lean of the body to bring the projected center of mass over the estimated area of support. It groups landmarks within 21 mm of the floor and allows pressure to shift up to 44 mm within a contact patch. The upward forces must support the combined weight of the body and hand loads while balancing their moments. These contact dimensions are modeling assumptions. The forces have no force plate calibration.
4. For each modeled axis the required moment is the negative sum of external moments on the distal segments. The optimizer minimizes the sum of squared activations subject to matching that moment, with each activation between zero and one. Each group's peak torque in N·m is an illustrative, fixed parameter. For groups with more than one action, the display uses the highest demand. These separate axis solutions do not enforce simultaneous multi-joint muscle equilibrium.
5. [smooth.js](src/smooth.js) subdivides each indexed surface, smooths the shape and normals and interpolates its skeletal weights and palette coordinates. [ribs.js](src/ribs.js) rounds the external oblique and erector spinae near the ribs and blends their motion with nearby rib vertices. [hip.js](src/hip.js) fits the pelvic and thigh attachments of the gluteus maximus and the pelvic ends of the long hamstrings to the corresponding bone surfaces. These adjustments are specific to the included rig. They do not simulate tissue contact or affect the activation estimates. [view.js](src/view.js) colors the rig and draws a depth pass before blending the nearest connective and inactive muscle surfaces separately. This avoids stacking transparent surfaces over deep muscles. [main.js](src/main.js) ranks the estimates. A percentage is a fraction of the assumed torque capacity. It is not a measurement of muscle excitation or a percentage of maximal EMG.

For forward trunk flexion the model shares demand between rectus abdominis (80 N·m) and both obliques acting together (40 N·m combined). Side bending uses the obliques (50 N·m) and quadratus lumborum (35 N·m) on the side opposing the external moment. These are illustrative allocations of the model's existing total capacities. The [anatomical actions](https://www.kenhub.com/en/library/anatomy/the-lateral-abdominal-muscles) inform which muscles participate. The allocation and predicted percentages have no individual calibration. The [Scale preset](https://iyengarbks.yoga/pose/tolasana) approximates a crossed-leg hand balance. Its support comes from palm placement and leg clearance.

[collision.js](src/collision.js) checks overlapping groups of spheres attached to the posed skeleton, including the heels, forefeet, toes, palms and fingers. It tests short sweeps along manual edits and checks preset and saved positions before displaying them. Connected body parts share tissue at joints, so the checks omit their shared ends. These shapes approximate the anatomy. Close contact can still leave small gaps or local intersections. Contact limits motion without adding forces to the load estimate.

The model assumes static floor-supported holds. Arbitrary joint edits may allow floating limbs or impossible stances. The balance check cannot establish a pose's safety. Wall support, contact between body parts, dynamic forces, tendon stretch, passive forces, individual muscle lengths, rotational stabilization and co-contraction are not solved. Unmodeled muscles fade along with the low-demand ones. A strength warning indicates a positive residual after saturating the available groups. Estimates that reach the assumed strength limits are especially uncertain. The warning refers only to the modeled capacities. Some anatomical structures are displayed without a corresponding actuator. Use for exploration only.

## Checks and reference points

Run `npm test` for free fall, zero gravity, unassisted actuation, frame-rate independence, contact forces, friction, plastic set, floor contact, palm support, weight transfer, load conservation, a shoulder lever-arm calculation, left/right mirroring, saturation, angle sensitivity and unsupported stance checks. With the development server running, run `node check.mjs` for browser tests. Set `CHROMIUM_PATH` to a compatible executable or install the Playwright browser with `npx playwright install chromium`. The checks write screenshots to `test-results/`.

The following comparisons concern the Guided calculation only.

- [OpenSim static optimization](https://opensimconfluence.atlassian.net/wiki/spaces/OpenSim/pages/53089619/How+Static+Optimization+Works) describes the general method. Kinetica uses a simplified independent-axis implementation. It does not run OpenSim.
- [Standing yoga biomechanics, Tables 1 and 2](https://pmc.ncbi.nlm.nih.gov/articles/PMC8391656/) provides an external comparison. The default Warrior II simulation gives greater quadriceps demand on the lead side, consistent with the direction of the vastus lateralis EMG difference. It predicts extension at the rear knee where the study reports flexion. It also underestimates the contrast in knee extension demand between Chair and Warrior II. Results are sensitive to assumed contact forces and pose geometry. There is no quantitative validation against EMG.
- [EMG study of 16 yoga postures](https://pubmed.ncbi.nlm.nih.gov/37949547/) reports greater trunk flexor activity during Boat than Plank, with less activity in Downward Dog. The default rectus abdominis estimates have that ordering. The solver does not capture all the stabilizing activity seen in [other EMG comparisons](https://pubmed.ncbi.nlm.nih.gov/29122250/), including simultaneous abdominal oblique recruitment.
- [Review of shoulder moment arms](https://pubmed.ncbi.nlm.nih.gov/30411350/) supports including anterior and lateral deltoid contributions during abduction. It does not establish the torque capacities used here.

## Anatomy credit

[human-muscle-rig](https://github.com/robin38n/human-muscle-rig/releases/tag/v1.0.0) © 2026 Robin Neubauer, licensed under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Adapted from [BodyParts3D](https://dbarchive.biosciencedbc.jp/en/bodyparts3d/), © The Database Center for Life Science licensed under CC Attribution 4.0 International. The included GLB and metadata are unmodified. Kinetica subdivides, poses and recolors the model at runtime. See the [original notice](public/rig/human-muscle-rig.NOTICE.md).
