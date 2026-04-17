import config from './config.js';
import { Evolution } from "./src/Evolution.js";
import { Network } from "./src/Network.js";
import { Genome } from "./src/Genome.js";

export default class Run {
  constructor(props = {}) {
    // Use `in` so that legitimate falsy overrides (e.g. mutationRate: 0) are honored.
    for (const prop of Object.keys(props)) {
      if (prop in config) {
        config[prop] = props[prop];
      }
    }
    this.population = config.population;
    this.evolution = new Evolution();
  }

  /**
   * Build a Generation worth of networks from previously trained data.
   */
  initialGeneration(data) {
    if (typeof data === 'string') {
      data = JSON.parse(data);
    }
    return data.map(network => new Network(network, true));
  }

  setTrained(data) {
    this.trainData = data;
  }

  /**
   * Materialize the next generation, then prune old generations to bound memory.
   * Keeps only the most recent 3 generations (the previous bug kept the OLDEST).
   */
  nextGeneration() {
    const newGeneration = [...this.evolution.nextGeneration()].map(network => new Network(network));

    if (this.evolution.generations.length > 3) {
      this.evolution.generations = this.evolution.generations.slice(-3);
    }

    return newGeneration;
  }

  networkScore(network, score) {
    this.evolution.addGenome(new Genome(score, network.data));
  }

  computeScore(network, inputs) {
    return this.evolution.constructor.computeScore(network, inputs);
  }
}
