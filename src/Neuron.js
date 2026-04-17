import Utils from "./utils.js";

export class Neuron {
  constructor({ value = 0, weights = [], bias = 0 } = {}) {
    this.value = value;
    this.weights = weights;
    this.bias = bias;
  }

  /**
   * Populate neuron with random weights and a random bias.
   * Bias lets a neuron fire even when all inputs are zero, which dramatically
   * widens the family of functions the network can represent.
   */
  populate(length) {
    this.weights = Array.from({ length }, Utils.randomValue);
    this.bias = Utils.randomValue();
    return this;
  }
}
