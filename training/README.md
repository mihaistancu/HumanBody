# Training a movement controller

## First experiment

Run `npm run train` with Node 24 after installing the locked dependencies. The job runs locally in one process. It simulates a fixed list of tasks, generates examples in memory, trains the network, searches three feedback strengths and checks the chosen candidate. The seed and step counts are fixed. Set `TRAIN_SECONDS` to change the default 120 second budget. The deadline is checked between simulation seconds and epochs. There is no background polling or external service. A timeout or failed quality gate leaves the existing weights alone. A completed evaluation writes `test-results/training.json`.

A controller for all movements needs to know the current state and the goal, including the desired timing and contacts. [The planner](../src/goals.js) currently chooses intermediate targets and decides when to transfer weight. [MuJoCo](../src/dynamics.js) carries velocity, load and contact across those targets. The first trainable part sits downstream of the planner and upstream of activation dynamics. It cannot invent a new footstep or correct a missing collision shape.

Every 20 ms, the same network evaluates each tensile path using ten features. These include requested excitation, actual activation, recent command changes, strain, length rate, the current goal error projected onto the path via its moment arms, relative floor reaction and pelvis velocities. A hidden layer of 16 units learns a gain on the difference between command and activation. This keeps the correction zero at equilibrium. The output anticipates the change in excitation averaged over the next 20, 40 and 60 ms. Future values are training labels only. The physical solver still runs at 300 Hz. Recruitment can include opposing paths. No fixed minimum contraction is imposed.

The demonstrations come from the current assisted controller. Generating data through physics avoids inventing muscle labels from names of poses, but inherits the teacher’s mistakes and lacks human measurements. The Airplane balance, loaded elbow and standing tasks are small engineering benchmarks. A successful demonstration of balance with motor assistance does not establish that the muscles could produce the same movement unaided.

## How to read the measurements

- Compare forecasts with holding the latest command constant. Validation uses all paths, including quiet ones. Training keeps a deterministic subsample of quiet paths.
- Each candidate runs in the physics loop. It must pass accuracy and stability checks. Rank survivors by relative changes in four equally weighted measures. Smaller is better. The measures are integrated squared activation, absolute path work in joules, RMS applied assistance moment and RMS acceleration of eight landmarks sampled at 10 Hz. Absolute work includes passive forces. None of these measures is measured human calorie expenditure.
- Check low head height, time without measured support, travel of loaded ankles and final landmark error separately. Ankle travel includes foot rolling and is only a slip indicator. Final error compares positions relative to the pelvis and the height of the pelvis over the last second. These checks are designed for upright tasks. They would be wrong for intended floor contact, walking or flight.
- The evaluation transitions are separate from training and blend selection. Repeated development runs can influence design, so freeze a fresh benchmark before claiming generalization. The validation and comparison jobs share the same rig, assistance, initial conditions, simulation horizon and controller settings.

## Independent audit

Run `npm run audit:motion` after training. It has a separate 90 second budget and writes `test-results/audit.json`. These six tasks were reserved until after choosing the policy. They include new directions and new hand loads, so some endpoint names also appear in training. Each trial starts from the same one-second settling period with prediction off. The baseline uses the existing solver. The candidate turns on prediction at movement onset. The comparison uses default assistance. The audit never modifies the network.

### Pilot results

The [training report](results.json) records 87,369 sampled path observations across eight transitions. These samples are correlated. They do not represent 87,369 independent movements. Forecast RMSE on three validation tasks dropped from 0.00564 to 0.00429 in activation units. Earlier designs failed the forecast or motion comparison. The selected model applies 75% of the bounded correction on decreasing demand and 36% on increasing demand, reflecting slower relaxation.

[Six separate trials](audit.json) compare prediction enabled with prediction disabled. Changes below are relative to the original assisted controller. A negative value means less of the measured quantity.

| Transition | Per hand | Effort | Work | Assist | Acceleration |
| --- | ---: | ---: | ---: | ---: | ---: |
| Biceps curl → Airplane | 0 kg | -0.13% | -0.49% | -0.05% | +0.16% |
| Airplane → T-pose | 0 kg | -0.86% | -0.45% | -0.01% | -0.59% |
| Warrior II → T-pose | 0 kg | -1.34% | -0.64% | -0.24% | -0.04% |
| Mountain → Biceps curl | 6 kg | -0.29% | -0.27% | -0.01% | -0.12% |
| T-pose → Biceps curl | 2 kg | -0.81% | -0.54% | +0.00% | +0.03% |
| Chair → Mountain | 1 kg | -1.08% | -0.61% | -0.27% | -0.17% |

Average effort fell 0.75%. Absolute path work fell 0.50%. The 0.12% average reduction in RMS acceleration is too small to claim a visible improvement. Both controllers maintained measured support on all six tasks. Loaded ankle travel increased by about 5.8 cm on Airplane → T-pose. Future evaluations should track contact surface speed and distinguish rolling from sliding. These small differences warrant a broader benchmark before changing the default.

## Next experiments in order

1. **Verify the body can carry the load.** Sweep joint configurations, check moment arms, force ranges and residual torques. Compare simulated trajectories to independently licensed motion capture, force plates and EMG when available. Resolve paths missing from the rig before requiring muscle-only balance.
2. **Generate goal-directed demonstrations.** Define start and end distributions over whole-body state, timed contact phases and target velocities. Search feasible support sequences through shared states. Optimize force and excitation histories with the full dynamics, friction and joint limits. Require terminal pose accuracy and a stable hold before minimizing activation, work, jerk, foot slip and assist. Keep failed attempts with failure labels for recovery training.
3. **Learn coordination and correction separately.** Fit a low-dimensional representation of successful excitation sequences and measure reconstruction and balance on held-out movements. Train a goal-conditioned recurrent policy to schedule those patterns. Learn a forward model from the current state and a copy of the motor commands. Use prediction errors to correct timing and stiffness. Test against the current feedback loop under pushes, varied loads, delayed signals, mirrored tasks and unfamiliar starting states. Gradually reduce assistance and reject policies that compensate by falling, jumping or exploiting contacts.
4. **Expand coverage by support family.** First standing, then kneeling, seated, supine, prone, hands and inversions. Evaluate both directions, interruptions, recovery and long holds. Hold out entire pose families. Use deterministic short screens to find failures, then spend long simulation budgets on those failures. Cache successful segments with their required entry conditions. Always check actual state before reusing them.
5. **Add dynamics.** For walking, target velocity and alternating load acceptance. For jumping, specify takeoff, permissible flight, landing and recovery. Preserve momentum at boundaries. Apply contact and speed costs by phase. Compare a spiking implementation with a conventional recurrent model only if it improves latency, robustness or compute at matched accuracy.

## Research behind the design

[Neural manifolds](https://pubmed.ncbi.nlm.nih.gov/28595054/) motivate testing a compact coordination representation. [Optimal feedback control](https://www.nature.com/articles/nn963) motivates correcting errors that threaten the task. [Cerebellar forward models](https://pmc.ncbi.nlm.nih.gov/articles/PMC8082178/) motivate learning predictions and comparing them to sensory feedback. [Reciprocal and coactivation commands](https://pubmed.ncbi.nlm.nih.gov/36309879/) motivate independent control of net torque and stiffness. These are engineering hypotheses. The current network predicts commands, not sensory consequences, and is not an anatomical model of the brain.

## Independent muscle control pilot

Run `npm run pilot` for one short experiment. `PILOT_SECONDS` accepts 10–600 seconds with a default of 60. This is a soft wall budget checked between paired trials, reserving five seconds for evaluation. Startup, a final round and evaluation may run over. The search uses one simulation at a time and sleeps after each round for approximately its compute time. Process priority reduction is best effort. This is neither a thermal monitor nor a hard CPU limit. No jobs continue in the background. Results overwrite only `test-results/independent.json`. The random sequence is seeded. The number of completed rounds varies with machine speed.

The initial pose is Mountain. After reset the only actions are 200 excitations at 50 Hz. The ordinary planner, torque solver, prediction blend and balance motors are bypassed. Muscle activation dynamics, passive tension, joint damping, gravity and collisions remain. A single sigmoid per path takes relative length change and speed, with shared slopes and individual biases. Paired random perturbations optimize time upright with costs for drift, height errors and effort. Training varies initial forward velocity by ±0.02 and ±0.07 m/s. Selection uses ±0.03. The final screen uses zero and ±0.045. Stop when head height drops 20 cm or horizontal pelvic drift exceeds 35 cm. These are loose failure thresholds, insufficient to certify a good hold.

In a local run (125 rounds, 24,101 control decisions, 55.6 seconds), passive holds lasted 1.72, 1.38 and 1.82 seconds. Learned holds lasted 1.68, 1.38 and 1.88 seconds in the same order. No policy passed the five-second screen. The roughly 433 decisions per wall second include pauses and evaluation. A more complex learner will have different throughput.

### Next data experiment

1. Check the physical model first. At several nearby standing configurations solve static force feasibility with unilateral contacts, friction and bounded muscle tensions. Record missing torque directions and residual loads. Investigate infeasible tasks before investing in training.
2. Give the policy whole-body position, velocity, contact, activation history and an endpoint goal. Generate actions through a learned compact coordination layer. Compare correlated exploration with a passive baseline and the local feedback pilot at equal compute. Keep the physics fixed. No scripted movement phases or extra forces during evaluation.
3. Save short sequences of observations, actions, outcomes, contacts and failure flags. Reuse achieved stable endpoints as additional goals with recomputed rewards. Keep original failures. Split by starting conditions and goals before replay. Never reward a fall as a successful floor transition.
4. Screen initially for 10-second holds, small disturbances in both horizontal axes and no unintended contacts. Compare posture error, loaded surface slip, acceleration, effort and recovery on unseen starts across seeds. Promote only after reproducible gains. Then expand the goal radius, introduce changes of support and test interrupted transitions. Use human motion data as an independent realism check.
5. Budget longer work in checkpointed batches with a measured improvement gate. Stop on plateaus. The pilot itself starts fresh each run. Walking and jumping need separate velocity, flight and landing evaluations.

## Mountain balance test

In Physics, choose **Balance test**. This starts a new 70 kg, unloaded Mountain trial at standard gravity and friction. Let it settle for three seconds. Choose a direction and press **Push** for a 22 N pelvic force lasting 0.2 simulated seconds. **Strong backward** instead applies 54 N. The controller can take one backward step with the right foot. Use Reset pose before another trial. Give it time to recover. Reset restarts the trial. End test returns to ordinary physics. The app does not train in the background.

The network has paired rectified units per joint and a sparse output layer for 200 muscle paths. At 50 Hz it senses joint angles, center of mass and filtered center velocity. It gets no push timing or force input. MuJoCo advances at 300 Hz with activation delays, passive tissue forces, joint damping, contact and gravity. The only external command in the direct loop is the test push. There is no root stabilization, joint motor, target interpolation or step planner.

This is a structured initialization. The output layer fits nonnegative combinations of muscle moment arms at Mountain. The input weights start from posture feedback, including ankle feedback, and gravity offsets. Seeded search tunes 49 parameters shared across the spine and legs using a nine-second sequence of four pushes. Arm and neck gains remain fixed. The seed already survived this sequence. Optimization reduced the combined loss for sway, velocity, height and effort from 40.23 to 34.47. The learned policy is specific to this rig and joint order. Some standing activations remain high, including the psoas. There is no physiological calibration or recovery from the floor.

Run `npm run train:stance` for up to 65 trials with a 110-second soft budget. The trainer rests between trials and reports process CPU relative to one core and peak resident memory. It writes the best candidate to `test-results/stance.json` without changing the app. Use `npm run audit:stance -- test-results/stance.json` to check a candidate or `npm run audit:stance` to check the bundled weights. Only the net field belongs in src/stance.json.

The [saved audit](stance-audit.json) covers a one-minute hold, eight directions, two stronger pushes and two sequences. The last five-push sequence was added after selecting weights. These are engineering checks on one model. Recovery requires center of mass within 1 cm of its three-second position and filtered speed under 1.5 cm/s throughout the final two seconds. We also check head height, excessive displacement and measured support after initial settling. Times are simulated. The CPU measurement covers the evaluation loop and rests, excluding startup.

## Reducing quiet effort and recovering with one step

Run `npm run train:effort` to fit resting output offsets against the bundled Mountain network. Each round uses measured moment arms and estimated force capacity to redistribute activation under a squared activation penalty. The update is damped and retested under gravity. The score is mean summed squared activation in seconds 4–6. It fell from 2.947 to 0.914. This is a local improvement for this simulation. It measures neither metabolic energy nor a proven minimum. The candidate goes to test-results/lean.json.

Run `npm run train:step` after that fit to refine the [recovery seed](recovery-seed.json). The seed includes the swing weights found in earlier short searches. The final run freezes the first 48 weights and optimizes the landing feedback and sustained stance with seeded perturbations. It rests between trials and stops after 82 attempts or a soft 150-second limit. The output is test-results/recovery.json. Use `npm run audit:step -- test-results/recovery.json` before promoting a candidate. With no arguments the audit checks the bundled policy.

The controller senses backward displacement and speed. A hand-set threshold starts a single timed response. Learned weights adjust the drive to both legs. After 0.4 seconds a bounded least-squares solver redistributes muscle commands across the entire body using current moment arms. The movement still emerges through tendon forces and contact. This is a hybrid controller with a designed timing structure. The network has yet to learn which foot to use, when to step in arbitrary directions or how to chain steps.

The [step checks](step-audit.json) measure right foot unloading while the left supports the body, ankle rise, displacement at renewed load, continued support, and speed over the final two seconds. A pass requires at least three consecutive unloaded samples at 50 Hz, over 6 mm of ankle rise, over 8 cm of backward travel, speed below 2.5 cm/s over the final two seconds, and at least 65 N on each foot for 95 of the last 100 samples. We also require head height above 1.49 m, horizontal head displacement from the center of mass below 13 cm and summed squared activation below 12 after two seconds. Ankle rise is measured at the ankle joint, not the toe. These tests are specific to the unloaded 70 kg Mountain model. They do not rule out foot roll, drift, or a later fall.

## Adaptive recovery in Balance test

The live experiment adds a radial basis classifier to the single-step controller. It samples 240 ms of horizontal center velocity at 50 Hz. Each learned example supplies a foot and muscle feedback weights. The first matching sample starts a step. Outside the learned regions the body keeps balancing in place. The selector receives no push magnitude, direction or timer. Step length comes from the resulting forces in the simulator. The controller still uses a timed swing and a landing solver.

On a Mac connected to power, `npm run train:choices` launches a detached worker. It continues independently of chat while the Mac stays awake. Use `npm run status:choices` to check progress and `npm run stop:choices` to request a stop. Remove the STOP file in test-results/choices before resuming with the same command. Checkpoints require unchanged simulation and training code. Starting after completion archives the previous directory and starts fresh. Each launch allows 90 minutes by default, up to 650 rounds total. Checks between trials cover elapsed time, memory, CPU average, power and macOS warning reports. Results stay local.

Run `node training/select-choices.js` after training to prepare a narrower set of early triggers. Run `npm run audit:choices -- test-results/selected.json` before considering replacement of src/steps.json. Run `npm run audit:choices` for the bundled controller. The [combined checks](decision-audit.json) include four unseen pushes, varied settling times and 12 seconds of observation after each push. Trigger widths were tuned using this suite, so these checks measure regression performance. Strong forward and lateral recovery, multiple steps and arbitrary starting poses remain open.

## Strong sideways and forward pushes

Use `npm run train:directions` on a plugged-in Mac for a detached, low-priority search. The worker runs without a chat session. It does not prevent sleep or restart automatically after reboot. Use `npm run status:directions` for current results and `npm run stop:directions` for a controlled stop. To resume, remove the STOP flag in test-results/directions if present and run the same training command. Keep the simulation, training source and bundled weights unchanged until the run ends.

The worker checkpoints after each search attempt. It targets 90 N in each lateral direction and 165 N forward, applied for 0.2 seconds to the pelvis of the 70 kg Mountain model. Each launch has a 90-minute budget checked between trials, with up to 6,500 search rounds across resumes. It checks power and macOS warning reports every 15 seconds, rests between simulations, and stops on battery, unavailable power or thermal data, a warning, peak process memory over 800 MiB or average CPU above 65% of one core after startup.

The search modifies the weights of timed muscle drives and feedback terms. Each direction has a separate pool of candidates. A second timed feature lets the hip move the swing foot after unloading. Successful lateral weights can seed the other side. The stepping side is constrained to the outward foot for lateral pushes and the right foot for forward pushes. The classifier still receives only the recent velocity history. The short score rewards recovery, landing in the push direction and low effort. Ankle movement under load is a proxy for drift and includes rolling on the foot.

A short trial can earn a high score while still falling later. Only the verified list counts accepted policies. Acceptance requires a 5-second replay and three 12-second simulations with different push times, the combined selector, direction and loading checks, and limited ankle drift. The candidate includes the bundled backward responses. Use `npm run audit:directions` for 24 joint regression checks against test-results/directions/candidate.json before promoting it. The audit fails if any strong direction is missing. The worker never changes the shipped model.

## Balance after touchdown

Run `npm run train:landing` for detached training under the same Mac power, thermal, memory and CPU checks. Use `npm run status:landing` to see results and `npm run stop:landing` to stop after a trial. To resume an interrupted run remove the STOP flag if present in test-results/landing and relaunch with unchanged sources. The default budget is 90 minutes per launch with up to 3,000 rounds across resumes. Sleep pauses computation and counts against elapsed time. The worker needs neither a chat session nor network access.

The starting actions in landing-seeds.json are the best recorded steps from the previous directions run. The controller tracks unloaded samples of the stepping foot at 50 Hz. After at least three unloaded samples and renewed load above 160 N, the second set of weights can affect the muscles. It adjusts the response to impact, center of mass position and speed, and sustained stance. Training holds the original swing fixed and tests progressively longer recoveries of 3, 5, 8 and 12 seconds. Stability, drift of loaded ankles, load sharing, lean and effort affect selection. The pass field in the short simulation excludes the extra direction and drift checks. Only the verified list means the entire acceptance procedure passed.

Each successful policy is tested with the existing selector on three 12-second trials and one 20-second trial with different initial settling times. The worker preserves bundled responses, skips previously verified directions, and writes the combined model to test-results/landing/candidate.json without modifying the website. Use `npm run audit:landing` to check all three strong directions and prior behavior before releasing a complete model. Use `npm run audit:lateral` to check the bundled sideways and older responses. See the [sideways replays](lateral-replays.json) and [combined checks](lateral-audit.json). These are specific to the tested Mountain stance, pushes and time windows.

The bundled model now includes the 165 N forward response alongside both 90 N sideways responses. The [forward replays](forward-replays.json) cover three 12-second recoveries and a 20-second recovery. Run `node training/verify-choices.js src/steps.json --directions` to reproduce the [24 combined checks](landing-audit.json) without the local training checkpoint. The forward step uses the right foot. Loaded ankle travel in the forward replays was 10.2 to 10.8 cm, close to the 11 cm limit. This metric includes foot roll.

## Imitation pilot

Run `npm run train:imitation` for a detached pilot with the same power and resource guards. Check `npm run status:imitation` or request a controlled stop with `npm run stop:imitation`. Remove the STOP flag under test-results/imitation to resume with unchanged sources. The worker saves a checkpoint per round and runs at most 180 rounds. Its model and candidate remain experimental and do not change app behavior.

The four assisted demonstrations cover Mountain to Airplane and back, and Mountain to T-pose and back. A normalized radial basis network fits requested muscle excitations, joint state and center position as functions of initial geometry, goal geometry and elapsed phase. Separate feedback uses the existing stance network with shared gains and leg offsets. Timings are inherited from demonstrations. This pilot does not learn independent route planning.

Early practice restores physical state shortly before weight transfer or at the settled starting pose. Recorded assistance torques are faded in discrete stages only in these practice windows. Full trials start from the original pose without assistance or warmup. Selection scores completion, support, endpoint error, tracking, effort, travel and speed changes. The endpoint metric uses pelvis-relative landmarks. A pass at eight seconds does not establish long-term stability. The final held-out tests run T-pose to Airplane and back without feeding their demonstrations to the model.

## Foot mechanics in One-leg hold

Use the two checkboxes in the experiment to restart with either mechanical change or both. The flexible arch splits each foot into a rear and front segment around a damped midfoot hinge. The big toe pivots separately from the other toes. Hallucis tendon sites follow that segment. Contact samples and skin weights are partitioned by position in the rest geometry. The load shown for the big toe is its own floor contact force, already included in the total foot load.

Joint pivots, springs, damping, inertia and weight partitions are approximations. The comparison retains the preview controller and distributes its existing toe feedback gains across the two toe joints. The added arch has a passive spring and tendons crossing it. The model has no independently trained big-toe policy. These changes apply to the isolated hold only. The existing standing and recovery networks still use the original rig.

Run `npm run audit:feet` to recreate the [four-way comparison](foot-audit.json). The time is the first detected stop condition and includes initial settling. Each configuration uses the same starting angles and a 15-second cutoff. The result measures this controller's compatibility with the different mechanical models, not anatomical accuracy.

## Arch and big toe sensitivity

Run `npm run audit:arch`, `npm run audit:toe`, or `npm run audit:pad` to vary one factor at a time with the split foot enabled. The scripts measure regional vertical force shares over 0.2–1 second and repeat the baseline to check determinism. They do not measure pressure per area. In the [stiffness sweep](arch-audit.json), a 10% change around 480 N m/rad shifted hold time by 0.04–0.06 seconds. Toe-drive offsets act on the desired joint moment before muscle recruitment.

The [pad sweep](pad-audit.json) adds thickness to the underside of the hallux collision hull. Negative clearance represents compression in the contact solver. The rendered anatomy is unchanged. The One-leg hold UI defaults to 1 mm, the smallest half-millimeter increment tested with sustained early toe load. This is an experimental setting, not a measured tissue thickness. Set it to 0 mm for the original split-foot comparison. Neither the 15-second target nor anatomical validity has been established.

### Individual pose holds

Open Physics → Equilibrium → Individual pose tests. Each trial starts independently at 70 kg, with no external support, a flexible arch and a 1 mm big toe pad. The controller uses fixed initial muscle recruitment plus feedback. For unfitted poses the starting load estimate uses low points of the physical collision shapes. A small whole-body tilt and height adjustment align the hulls with the floor before starting. Tabletop, Cat and Cow also allow initial ankle and knee adjustment for shin clearance. The initial reaction estimate contributes only to muscle commands. Actual forces come from ground contact and the muscles during playback.

Run `npm run audit:poses` followed by `node training/pose-report.js` to refresh the selection menu. The full report in `test-results/holds-60.json` distinguishes the first posture error from the end of each run.

- Posture compares 14 body landmarks relative to the pelvis with the grounded pose, retaining the original world axes. Drift starts at 5 cm RMS or 10 cm maximum error. A drifting trial continues.
- The base is the convex hull of loaded contact patch centers above 1 N. It is an approximation of the support area. The check stops after 0.30 seconds more than 9 cm outside that hull, 0.12 seconds without loaded contacts, or a center-of-mass drop exceeding both 8 cm and 20% of starting height.
- A 60-second hold requires a steady finish. Compare successive five-second averages of center-of-mass displacement and posture RMS. Flag either growing by more than 1 mm twice in a row and over 5 mm in total. Growth in the final three windows prevents a pass. A hold also requires filtered center-of-mass speed below 2 cm/s over the last second. A trial that settles after posture drift can have changed its supporting limbs or slumped. This is recorded separately from a successful hold. These are engineering thresholds, not a proof of stability or a physiological validation.

### Fitting the pose library

Run `node training/pose-holds.js --screen` to generate the 15-second baseline before the first `npm run fit:poses`. The search snapshots the baseline and checkpoints each pose in `test-results/posture/`. Repeating the command resumes those checkpoints. Use a fresh checkpoint directory after changing the rig, controller, goals or scoring. Create a file named `STOP` in that directory to stop between trials.

The first pass bounds changes in joint angles and fits muscle recruitment against inverse dynamics at rest. The second pass retries poor starts with less settling time, and tries Mountain's supporting legs for overhead and outstretched arms. The solver can stop with unbalanced forces. A numerical candidate is only an initial condition. Real-time feedback must still keep the body up. Filter out invalid joints, large residuals, excessive floor penetration, and starts already outside the pose tolerance. Compare both time before drift and duration supported with the previous run. For existing full holds require improvements in both peak and RMS errors. Replay selected starts independently with different render intervals before saving the library. Fitting uses a 15-second screen. The final menu uses the independent 60-second audit. This is a bounded local search. It neither certifies stability nor establishes minimum effort.

### Library equilibrium search

Use the same rig and controller revision through a campaign. From the project root, run these in sequence on AC power.

1. `node training/observe-library.js` records each original pose at 90 seconds or its first posture or support failure.
2. `node training/screen-corrected.js` checks the other controller on previous failures.
3. `node training/check-cobra.js` measures the bilateral contact and feedback variant.
4. `node --max-old-space-size=512 training/equilibrium-search.js` compares the original poses and candidate changes, then replays selected candidates using different observation intervals. Results go into `src/verified-holds.json` after each round. The browser uses that file to select the starting condition, contact geometry and muscle controller together.

The working directory is `test-results/equilibrium/`. Preserve it to resume, or move it aside before starting a new campaign. Create `STOP` in it to stop. The search checks for AC, thermal and performance warnings on macOS, memory, CPU time and a two-hour limit per invocation. Resume by rerunning the same stage after clearing the reason it stopped. The simulation includes no fatigue.

`baseline.json` records early joint movement, residual moments, muscle activation and floor loads. A large residual during motion can reflect acceleration. It does not by itself diagnose muscle weakness. `progress.json` includes the held reference pose, high-activation paths to investigate, each attempted change and replay metrics. `review.md` summarizes the results. Best time includes trials that did not satisfy the final checks. The library retains earlier holds if no verified improvement is found.

The symmetry check compares left and right forces on the arms, legs and total support from one second onward. The mean is the time average of the largest of the three absolute differences per sample. Angles use RMS across matching left/right joint coordinates. Screening thresholds allow small differences. The contact motion metric is horizontal displacement of the loaded segment origin, which also includes rolling and rotation. These are engineering checks. Equal forces alone do not establish that the anatomy, effort or intended contacts are accurate.
