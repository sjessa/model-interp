import React, { useState, useEffect, useRef } from 'react';
import { Settings2, Calculator, BarChart3, Info } from 'lucide-react';

const App = () => {
  // States for inputs and references
  const [i1, setI1] = useState(1.0);
  const [i2, setI2] = useState(1.0);
  const [r1, setR1] = useState(0.0);
  const [r2, setR2] = useState(0.0);

  // Function regime state
  const [funcRegime, setFuncRegime] = useState('saturation');

  const canvasRef = useRef(null);

  // Define the mathematical functions
  const evaluateFunction = (type, v1, v2) => {
    switch (type) {
      case 'saturation':
        // y = min(1, i1 + i2) -> The DeepLIFT paper example
        return Math.min(1, v1 + v2);
      case 'linear':
        // y = i1 + i2
        return v1 + v2;
      case 'synergistic':
        // y = i1 * i2 -> Pure interaction
        return v1 * v2;
      case 'threshold':
        // y = 1 if i1 + i2 >= 1.5, else 0
        return (v1 + v2) >= 1.5 ? 1 : 0;
      default:
        return 0;
    }
  };

  // Compute metrics
  const currentOutput = evaluateFunction(funcRegime, i1, i2);
  const refOutput = evaluateFunction(funcRegime, r1, r2);
  const deltaY = currentOutput - refOutput;

  // 1. ISM (In Silico Mutagenesis)
  // Difference between current state and changing feature back to its reference
  const ism1 = currentOutput - evaluateFunction(funcRegime, r1, i2);
  const ism2 = currentOutput - evaluateFunction(funcRegime, i1, r2);

  // 2. Gradient x Input
  // Compute numerical gradient (central difference) and multiply by (i - r)
  const eps = 0.001;
  const grad1Raw = (evaluateFunction(funcRegime, i1 + eps, i2) - evaluateFunction(funcRegime, i1 - eps, i2)) / (2 * eps);
  const grad2Raw = (evaluateFunction(funcRegime, i1, i2 + eps) - evaluateFunction(funcRegime, i1, i2 - eps)) / (2 * eps);

  // Clean up floating point errors near 0 for clean display
  const grad1 = Math.abs(grad1Raw) < 1e-10 ? 0 : grad1Raw;
  const grad2 = Math.abs(grad2Raw) < 1e-10 ? 0 : grad2Raw;

  const gi1 = grad1 * (i1 - r1);
  const gi2 = grad2 * (i2 - r2);

  // 3. Exact SHAP (Shapley Values for 2 features)
  // phi_1 = 0.5 * (f(i1, r2) - f(r1, r2)) + 0.5 * (f(i1, i2) - f(r1, i2))
  const shap1 = 0.5 * (evaluateFunction(funcRegime, i1, r2) - evaluateFunction(funcRegime, r1, r2)) +
                0.5 * (evaluateFunction(funcRegime, i1, i2) - evaluateFunction(funcRegime, r1, i2));

  const shap2 = 0.5 * (evaluateFunction(funcRegime, r1, i2) - evaluateFunction(funcRegime, r1, r2)) +
                0.5 * (evaluateFunction(funcRegime, i1, i2) - evaluateFunction(funcRegime, i1, r2));

  // Determine max possible output for color scaling
  let maxOutput = 2.0;
  if (funcRegime === 'saturation' || funcRegime === 'threshold') maxOutput = 1.0;
  if (funcRegime === 'synergistic') maxOutput = 4.0;

  // Render Heatmap using standard Canvas API
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    const width = canvas.width;
    const height = canvas.height;
    const maxVal = 2.0; // Input range [0, 2]

    const imageData = ctx.createImageData(width, height);

    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const mappedI1 = (x / width) * maxVal;
        // Invert Y axis so 0 is at bottom
        const mappedI2 = ((height - y) / height) * maxVal;

        const val = evaluateFunction(funcRegime, mappedI1, mappedI2);

        // Diverging colormap: Blue -> White -> Red
        const normalized = Math.max(0, Math.min(1, val / maxOutput));

        let rColor, gColor, bColor;
        if (normalized < 0.5) {
          // Blue to White
          const t = normalized * 2;
          rColor = Math.floor(t * 255);
          gColor = Math.floor(t * 255);
          bColor = 255;
        } else {
          // White to Red
          const t = (normalized - 0.5) * 2;
          rColor = 255;
          gColor = Math.floor((1 - t) * 255);
          bColor = Math.floor((1 - t) * 255);
        }

        const index = (y * width + x) * 4;
        imageData.data[index] = rColor;
        imageData.data[index + 1] = gColor;
        imageData.data[index + 2] = bColor;
        imageData.data[index + 3] = 255; // Alpha
      }
    }
    ctx.putImageData(imageData, 0, 0);

    // Draw Reference Point
    const rX = (r1 / maxVal) * width;
    const rY = height - (r2 / maxVal) * height;

    // Draw Current Point
    const iX = (i1 / maxVal) * width;
    const iY = height - (i2 / maxVal) * height;

    // Draw Line representing the full perturbation delta
    ctx.beginPath();
    ctx.moveTo(rX, rY);
    ctx.lineTo(iX, iY);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.6)';
    ctx.setLineDash([5, 5]);
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.setLineDash([]);

    // Reference Marker
    ctx.beginPath();
    ctx.arc(rX, rY, 6, 0, 2 * Math.PI);
    ctx.fillStyle = 'black';
    ctx.fill();
    ctx.strokeStyle = 'white';
    ctx.lineWidth = 2;
    ctx.stroke();

    // Current Marker
    ctx.beginPath();
    ctx.arc(iX, iY, 6, 0, 2 * Math.PI);
    ctx.fillStyle = 'red';
    ctx.fill();
    ctx.strokeStyle = 'white';
    ctx.lineWidth = 2;
    ctx.stroke();

  }, [i1, i2, r1, r2, funcRegime, maxOutput]);

  const Bar = ({ label, val1, val2, total }) => {
    // Normalize bar widths
    const maxBar = Math.max(Math.abs(deltaY) || 1, 2);
    const w1 = `${Math.abs(val1) / maxBar * 100}%`;
    const w2 = `${Math.abs(val2) / maxBar * 100}%`;

    return (
      <div className="mb-4 bg-slate-50 p-3 rounded-lg border border-slate-100 shadow-sm">
        <div className="flex justify-between mb-2">
          <span className="font-semibold text-slate-700 text-sm">{label}</span>
          <span className="text-xs font-mono bg-slate-200 px-2 py-0.5 rounded text-slate-800">Sum: {(val1 + val2).toFixed(3)}</span>
        </div>
        <div className="space-y-2">
          <div className="flex items-center gap-2">
            <span className="w-8 text-xs font-mono text-slate-500">i₁</span>
            <div className="flex-1 h-5 bg-slate-200 rounded overflow-hidden flex items-center">
              <div style={{ width: w1 }} className={`h-full ${val1 >= 0 ? 'bg-blue-500' : 'bg-red-500'}`}></div>
            </div>
            <span className="w-12 text-right text-xs font-mono">{val1.toFixed(3)}</span>
          </div>
          <div className="flex items-center gap-2">
            <span className="w-8 text-xs font-mono text-slate-500">i₂</span>
            <div className="flex-1 h-5 bg-slate-200 rounded overflow-hidden flex items-center">
              <div style={{ width: w2 }} className={`h-full ${val2 >= 0 ? 'bg-blue-500' : 'bg-red-500'}`}></div>
            </div>
            <span className="w-12 text-right text-xs font-mono">{val2.toFixed(3)}</span>
          </div>
        </div>
      </div>
    );
  };

  return (
    <div className="min-h-screen bg-slate-100 text-slate-900 p-4 md:p-8 font-sans">
      <div className="max-w-6xl mx-auto space-y-6">

        <header className="bg-white p-6 rounded-xl shadow-sm border border-slate-200">
          <h1 className="text-2xl font-bold flex items-center gap-2 mb-2">
            <Calculator className="w-6 h-6 text-blue-600" />
            Attribution Method Comparison
          </h1>
          <p className="text-slate-600 text-sm">
            Observe how different interpretation algorithms calculate feature importance under complex interaction regimes. In Silico Mutagenesis (ISM) and Gradients fail to attribute importance in saturated states, while exact Shapley values account for the interaction coalitions.
          </p>
        </header>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">

          {/* Controls Panel */}
          <div className="bg-white p-6 rounded-xl shadow-sm border border-slate-200 lg:col-span-1 space-y-6">
            <div className="flex items-center gap-2 border-b border-slate-100 pb-2">
              <Settings2 className="w-5 h-5 text-slate-400" />
              <h2 className="font-semibold">Model Configuration</h2>
            </div>

            <div className="space-y-3">
              <label className="block text-sm font-medium text-slate-700">Interaction Function</label>
              <select
                value={funcRegime}
                onChange={(e) => setFuncRegime(e.target.value)}
                className="w-full border border-slate-300 rounded-md p-2 text-sm focus:ring-2 focus:ring-blue-500 focus:outline-none"
              >
                <option value="saturation">Saturation: y = min(1, i₁ + i₂)</option>
                <option value="linear">Linear: y = i₁ + i₂</option>
                <option value="synergistic">Multiplicative: y = i₁ * i₂</option>
                <option value="threshold">Strict Threshold: y = 1 if (i₁ + i₂) ≥ 1.5</option>
              </select>
              <p className="text-xs text-slate-500">
                {funcRegime === 'saturation' && "Models an element where two inputs independently drive the output to a maximum threshold."}
                {funcRegime === 'linear' && "Strictly additive main effects. All methods yield similar relative results."}
                {funcRegime === 'synergistic' && "Output requires both features. Demonstrates cooperative binding."}
                {funcRegime === 'threshold' && "A sharp binary transition. Gradients are 0 everywhere except the boundary."}
              </p>
            </div>

            <div className="space-y-4 pt-4 border-t border-slate-100">
              <h3 className="text-sm font-semibold text-red-600 flex items-center gap-2">
                <span className="w-2 h-2 rounded-full bg-red-500 inline-block"></span>
                Current State (i)
              </h3>
              <div>
                <label className="flex justify-between text-xs text-slate-600 mb-1">
                  <span>Input 1 (i₁)</span>
                  <span className="font-mono">{i1.toFixed(2)}</span>
                </label>
                <input type="range" min="0" max="2" step="0.05" value={i1} onChange={(e) => setI1(parseFloat(e.target.value))} className="w-full accent-red-500" />
              </div>
              <div>
                <label className="flex justify-between text-xs text-slate-600 mb-1">
                  <span>Input 2 (i₂)</span>
                  <span className="font-mono">{i2.toFixed(2)}</span>
                </label>
                <input type="range" min="0" max="2" step="0.05" value={i2} onChange={(e) => setI2(parseFloat(e.target.value))} className="w-full accent-red-500" />
              </div>
            </div>

            <div className="space-y-4 pt-4 border-t border-slate-100">
              <h3 className="text-sm font-semibold text-black flex items-center gap-2">
                <span className="w-2 h-2 rounded-full bg-black inline-block"></span>
                Reference State (r)
              </h3>
              <div>
                <label className="flex justify-between text-xs text-slate-600 mb-1">
                  <span>Reference 1 (r₁)</span>
                  <span className="font-mono">{r1.toFixed(2)}</span>
                </label>
                <input type="range" min="0" max="2" step="0.05" value={r1} onChange={(e) => setR1(parseFloat(e.target.value))} className="w-full accent-slate-800" />
              </div>
              <div>
                <label className="flex justify-between text-xs text-slate-600 mb-1">
                  <span>Reference 2 (r₂)</span>
                  <span className="font-mono">{r2.toFixed(2)}</span>
                </label>
                <input type="range" min="0" max="2" step="0.05" value={r2} onChange={(e) => setR2(parseFloat(e.target.value))} className="w-full accent-slate-800" />
              </div>
            </div>
          </div>

          {/* Visualization & Results */}
          <div className="lg:col-span-2 space-y-6">

            <div className="bg-white p-6 rounded-xl shadow-sm border border-slate-200 flex flex-col md:flex-row gap-8 items-center justify-center">
              <div className="flex flex-col items-center">
                <span className="text-sm font-semibold text-slate-600 mb-3">Function Topology</span>
                <div className="flex items-center gap-3">
                  <div className="relative border border-slate-300 rounded shadow-inner overflow-hidden">
                    <canvas ref={canvasRef} width={250} height={250} className="w-[250px] h-[250px] block" />
                    {/* Axis labels */}
                    <span className="absolute bottom-1 right-2 text-xs font-mono font-bold text-slate-800 bg-white/70 px-1 rounded shadow-sm">i₁</span>
                    <span className="absolute top-2 left-2 text-xs font-mono font-bold text-slate-800 bg-white/70 px-1 rounded shadow-sm">i₂</span>
                  </div>
                  {/* Color Scale Legend */}
                  <div className="flex flex-col items-center justify-between h-[250px] text-xs font-mono text-slate-500 py-1">
                    <span>{maxOutput.toFixed(1)}</span>
                    <div
                      className="w-4 flex-1 my-2 rounded-full border border-slate-300 shadow-inner"
                      style={{background: 'linear-gradient(to top, rgb(0,0,255), rgb(255,255,255), rgb(255,0,0))'}}
                    ></div>
                    <span>0.0</span>
                  </div>
                </div>
              </div>

              <div className="flex-1 w-full space-y-4">
                <div className="bg-blue-50 border border-blue-100 p-4 rounded-lg">
                   <h3 className="text-sm font-semibold text-blue-900 mb-2">Mathematical State</h3>
                   <div className="grid grid-cols-2 gap-y-2 text-sm text-slate-700">
                      <span>f(i₁, i₂) [Current]</span>
                      <span className="font-mono text-right font-semibold">{currentOutput.toFixed(3)}</span>
                      <span>f(r₁, r₂) [Reference]</span>
                      <span className="font-mono text-right">{refOutput.toFixed(3)}</span>
                      <div className="col-span-2 border-t border-blue-200 my-1"></div>
                      <span className="font-semibold text-blue-800">Target Δy</span>
                      <span className="font-mono text-right font-bold text-blue-800">{deltaY.toFixed(3)}</span>
                   </div>
                </div>
                <div className="text-xs text-slate-500 bg-slate-50 p-3 rounded flex gap-2">
                  <Info className="w-4 h-4 shrink-0 mt-0.5" />
                  <p>Attribution methods attempt to mathematically assign credit for the <b>Target Δy</b> back to the individual input features i₁ and i₂.</p>
                </div>
              </div>
            </div>

            <div className="bg-white p-6 rounded-xl shadow-sm border border-slate-200">
              <div className="flex items-center gap-2 border-b border-slate-100 pb-2 mb-4">
                <BarChart3 className="w-5 h-5 text-slate-400" />
                <h2 className="font-semibold">Calculated Attributions</h2>
              </div>

              <div className="grid md:grid-cols-3 gap-6">
                <div>
                  <Bar label="ISM (Marginal Perturbation)" val1={ism1} val2={ism2} total={deltaY} />
                  <p className="text-xs text-slate-500">
                    Calculates f(current) - f(replace feature with reference). Fails in saturated regions because independently perturbing one feature is insufficient to drop the output below the saturation threshold.
                  </p>
                </div>

                <div>
                  <Bar label="Gradient × Input" val1={gi1} val2={gi2} total={deltaY} />
                  <p className="text-xs text-slate-500">
                    Evaluates the local derivative at the current state. In piecewise saturation or thresholds, the gradient often evaluates to exactly 0, providing no attribution regardless of feature input magnitude.
                  </p>
                </div>

                <div>
                  <Bar label="Exact SHAP (Shapley Value)" val1={shap1} val2={shap2} total={deltaY} />
                  <p className="text-xs text-slate-500">
                    Averages the marginal contribution of a feature across all possible coalitions of other features. <b>Note that the sum of the attributions strictly equals the Target Δy.</b>
                  </p>
                </div>
              </div>
            </div>

          </div>
        </div>
      </div>
    </div>
  );
};

export default App;
