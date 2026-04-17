// Library defaults. Tuned to be a reasonable starting point for most problems —
// modest population, low mutation rate (most genes shouldn't change per gen),
// small mutation steps, and elites preserved to lock in wins. Each demo
// overrides only what's special about its problem and explains why.
export default {
  networkSetup: {
    input: 3,
    hidden: [4],
    output: 1
  },

  population:        60,    // parallel attempts per generation
  fromPrevious:      0.2,   // fraction of population kept unchanged (elitism)
  newRandom:         0.1,   // fraction of population reseeded random (diversity)
  mutationRate:      0.08,  // per-gene chance to perturb during breeding
  crossoverRate:     0.5,   // per-gene chance to inherit from second parent

  mutationRange:     0.4,   // magnitude of each mutation
  numberOfChildren:  1,     // children per breeding pair (1 = max parent diversity)
};
