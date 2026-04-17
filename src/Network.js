import Utils from "./utils.js";
import { Layer } from "./Layer.js";
import { Neuron } from "./Neuron.js";

export class Network {
  constructor(data = null, basicType = false) {
    this.layers = [];
    if (data === null) return;
    if (basicType) {
      this.indexWeights = data.indexWeights;
      this.layers = data.layers.map(({ id, neurons }) => new Layer(id, neurons.map(neuron => new Neuron(neuron))));
      return;
    }
    let previousLayerNeurons = 0, index = 0;
    this.indexWeights = 0;
    this.indexBiases = 0;

    for (let item of data.neurons) {
      this.addLayers(index++, item, previousLayerNeurons, data.weights, data.biases);
      previousLayerNeurons = item;
    }
  }

  /**
   * Create initial network based on configuration
   *
   * @param numberOfInput - Number of input neurons
   * @param hidden - [] Array of hidden layers, where each item is number of neurons in this hidden layer
   * @param numberOfOutput - Number of output neurons
   */
  perceptronGeneration(numberOfInput = 1, hidden = [], numberOfOutput = 1) {
    let previousLayerNeurons = 0, index = 0;

    this.addLayers(index++, numberOfInput, previousLayerNeurons);
    previousLayerNeurons = numberOfInput;

    for (const numberOfNeurons of hidden) {
      this.addLayers(index++, numberOfNeurons, previousLayerNeurons);
      previousLayerNeurons = numberOfNeurons;
    }
    this.addLayers(index, numberOfOutput, previousLayerNeurons);
  }

  /**
   * Move from one layer to another.
   *
   * @param index - what is current layer index
   * @param numberOfNeurons - how many neurons are there in current layer
   * @param previousNumberOfNeurons - how many neurons were in previous layer
   * @param weights - flat weights for initial value of neurons
   * @param biases - flat biases (optional, defaults to zero for backward compat with older saves)
   */
  addLayers(index, numberOfNeurons, previousNumberOfNeurons, weights = [], biases = []) {
    const layer = new Layer(index).populate(numberOfNeurons, previousNumberOfNeurons);
    if (weights.length) {
      for (let j in layer.neurons) {
        for (let k in layer.neurons[j].weights) {
          layer.neurons[j].weights[k] = weights[this.indexWeights];
          this.indexWeights++;
        }
        layer.neurons[j].bias = biases.length > this.indexBiases ? biases[this.indexBiases] : 0;
        this.indexBiases++;
      }
    }
    this.layers.push(layer);
  }

  get lastLayer() {
    return this.layers[this.layers.length - 1];
  }

  /**
   * Hard copy of this network as a plain serializable object.
   */
  get data() {
    const networkData = { neurons: [], weights: [], biases: [] };
    for (let layer of this.layers) {
      networkData.neurons.push(layer.neurons.length);
      for (let neuron of layer.neurons) {
        networkData.weights.push(...neuron.weights);
        networkData.biases.push(neuron.bias);
      }
    }
    return networkData;
  }

  /**
   * Forward pass: feed inputs into the input layer, propagate through hidden
   * layers using sigmoid activation, return output layer values.
   */
  compute(inputs) {
    let neuronIndex = 0;
    for (let value of inputs) {
      if (this.layers?.[0]?.neurons[neuronIndex]) {
        this.layers[0].neurons[neuronIndex].value = value;
      }
      neuronIndex++;
    }
    for (let li = 1; li < this.layers.length; li++) {
      const prevLayer = this.layers[li - 1];
      const layer = this.layers[li];
      for (let neuron of layer.neurons) {
        let sum = neuron.bias;
        for (let i = 0; i < prevLayer.neurons.length; i++) {
          sum += prevLayer.neurons[i].value * neuron.weights[i];
        }
        neuron.value = Utils.activation(sum);
      }
    }

    return this.lastLayer.neurons.map((item) => item.value);
  }
}
