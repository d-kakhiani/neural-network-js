import Utils from "./utils.js";
import config from "../config.js";

export class Generation {
  constructor() {
    this.genomes = [];
  }

  /**
   * Genomes are kept sorted by score descending. Find insertion index for a
   * new score so the array stays sorted.
   */
  getGenomePosition(score) {
    for (let i = 0; i < this.genomes.length; i++) {
      if (score > this.genomes[i].score) {
        return i;
      }
    }
    return this.genomes.length;
  }

  addGenome(genome) {
    let index = this.getGenomePosition(genome.score);
    this.genomes.splice(index, 0, genome);
  }

  /**
   * Tournament selection: pick K random genomes, return the fittest.
   * Higher K = stronger selection pressure (fast convergence, low diversity).
   * Lower K  = weaker pressure (slow convergence, high diversity).
   */
  tournamentSelect(k = 3) {
    let best = null;
    for (let i = 0; i < k; i++) {
      const candidate = this.genomes[Math.floor(Math.random() * this.genomes.length)];
      if (!best || candidate.score > best.score) best = candidate;
    }
    return best;
  }

  /**
   * Genetic operators: crossover then mutation. Operates on a clone of
   * firstGenome's network and mixes in genes from secondGenome.
   */
  static* createSpecies(firstGenome, secondGenome, number = 1) {
    number = Math.max(number, 1);
    for (let i = 0; i < number; i++) {
      const { network } = structuredClone(firstGenome);

      // Crossover weights
      for (let index = 0; index < secondGenome.network.weights.length; index++) {
        if (Math.random() <= config.crossoverRate) {
          network.weights[index] = secondGenome.network.weights[index];
        }
      }
      // Crossover biases
      if (network.biases && secondGenome.network.biases) {
        for (let index = 0; index < secondGenome.network.biases.length; index++) {
          if (Math.random() <= config.crossoverRate) {
            network.biases[index] = secondGenome.network.biases[index];
          }
        }
      }
      // Mutate weights
      for (let index = 0; index < network.weights.length; index++) {
        if (Math.random() <= config.mutationRate) {
          network.weights[index] += Math.random() * config.mutationRange * 2 - config.mutationRange;
        }
      }
      // Mutate biases
      if (network.biases) {
        for (let index = 0; index < network.biases.length; index++) {
          if (Math.random() <= config.mutationRate) {
            network.biases[index] += Math.random() * config.mutationRange * 2 - config.mutationRange;
          }
        }
      }
      yield network;
    }
  }

  /**
   * Build the next generation. Composition is controlled by config:
   *   fromPrevious : elites carried over unchanged
   *   newRandom    : fresh random networks (preserve diversity)
   *   remainder    : children bred from tournament-selected parents
   */
  * generateNextGeneration() {
    let population = config.population;

    const fromPrevious = Math.round(config.fromPrevious * config.population);
    for (let i = 0; i < fromPrevious && i < this.genomes.length; i++) {
      if (population-- > 0) {
        yield structuredClone(this.genomes[i].network);
      }
    }

    const newRandom = Math.round(config.newRandom * config.population);
    for (let i = 0; i < newRandom; i++) {
      const newNetwork = structuredClone(this.genomes[0].network);
      newNetwork.weights = newNetwork.weights.map(Utils.randomValue);
      if (newNetwork.biases) {
        newNetwork.biases = newNetwork.biases.map(Utils.randomValue);
      }
      if (population-- > 0) {
        yield newNetwork;
      }
    }

    while (population > 0) {
      const childrenCount = Math.min(config.numberOfChildren, population);
      population -= childrenCount;
      const parentA = this.tournamentSelect();
      const parentB = this.tournamentSelect();
      yield* Generation.createSpecies(parentA, parentB, childrenCount);
    }
  };
}
