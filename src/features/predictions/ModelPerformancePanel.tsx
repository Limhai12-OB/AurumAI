import { Panel } from '@/components/shared/Panel'
import { cn, formatUtcDate } from '@/lib/utils'
import type { ModelInfo, ModelMetrics, PredictionClass } from '@/types'

const CLASSES: PredictionClass[] = ['DOWN', 'SIDEWAYS', 'UP']
const fixed = (value: number | null | undefined, digits = 3) => (value === null || value === undefined ? '—' : value.toFixed(digits))
const utcSeconds = (iso: string) => Date.parse(iso) / 1000

const METRICS: { key: keyof ModelMetrics; label: string; digits: number; lowerIsBetter?: boolean }[] = [
  { key: 'accuracy', label: 'Accuracy', digits: 3 },
  { key: 'balancedAccuracy', label: 'Balanced accuracy', digits: 3 },
  { key: 'macroF1', label: 'Macro F1', digits: 3 },
  { key: 'logLoss', label: 'Log loss', digits: 4, lowerIsBetter: true },
  { key: 'brierScore', label: 'Brier score', digits: 4, lowerIsBetter: true },
  { key: 'expectedCalibrationError', label: 'Calibration error (ECE)', digits: 4, lowerIsBetter: true },
]

/** Evaluation results of the active model, kept apart by the data each number was measured on. */
export function ModelPerformancePanel({ model, className }: { model: ModelInfo; className?: string }) {
  const { metrics, walkForward, split } = model
  const wf = walkForward.summary
  const walkForwardValue = (key: keyof ModelMetrics) =>
    key === 'accuracy' || key === 'balancedAccuracy' || key === 'macroF1' || key === 'logLoss' || key === 'brierScore' ? wf[key].mean : null

  return (
    <Panel title="Model Performance" tag={model.isDemoData ? 'Measured on demo data' : 'Out-of-sample evaluation'} className={className} bodyClassName="space-y-4 p-0 pb-3.5">
      {model.isDemoData && (
        <p className="mx-3.5 mt-3.5 rounded-md border border-primary/30 bg-primary/[0.06] px-3 py-2 text-[11px] leading-4 text-foreground">
          Every number below was measured on the simulated demo dataset. They are real results of the pipeline on that data, and
          they are not evidence about real XAUUSD.
        </p>
      )}
      <div className="overflow-x-auto">
        <table className="data-table">
          <thead>
            <tr>
              <th>Metric</th>
              <th className="text-right">Training<span className="block normal-case tracking-normal opacity-70">in-sample</span></th>
              <th className="text-right">Validation<span className="block normal-case tracking-normal opacity-70">uncalibrated</span></th>
              <th className="text-right">Walk-forward<span className="block normal-case tracking-normal opacity-70">mean of {walkForward.folds} folds</span></th>
              <th className="text-right">Final test<span className="block normal-case tracking-normal opacity-70">calibrated</span></th>
              <th className="text-right">Majority baseline<span className="block normal-case tracking-normal opacity-70">test</span></th>
            </tr>
          </thead>
          <tbody>
            {METRICS.map(({ key, label, digits, lowerIsBetter }) => {
              const test = metrics.test[key] as number | null
              const baseline = metrics.majorityBaselineTest[key] as number | null
              const better = !model.isDemoData && test !== null && baseline !== null && key !== 'expectedCalibrationError' && (lowerIsBetter ? test < baseline : test > baseline)
              return (
                <tr key={key}>
                  <td className="text-foreground">{label}{lowerIsBetter && <span className="text-muted-foreground"> ↓</span>}</td>
                  <td className="num text-right text-muted-foreground">{fixed(metrics.train[key] as number | null, digits)}</td>
                  <td className="num text-right">{fixed(metrics.validation[key] as number | null, digits)}</td>
                  <td className="num text-right">{fixed(walkForwardValue(key), digits)}</td>
                  <td className={cn('num text-right font-medium', better ? 'text-bull' : 'text-foreground')}>{fixed(test, digits)}</td>
                  <td className="num text-right text-muted-foreground">{fixed(baseline, digits)}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      <p className="px-3.5 text-[11px] leading-4 text-muted-foreground">
        Splits are chronological with {split.purgeRows} rows purged at each boundary. Train {split.train.rows.toLocaleString('en-US')} rows
        to {formatUtcDate(utcSeconds(split.train.end))} · validation {split.validation.rows.toLocaleString('en-US')} · test{' '}
        {split.test.rows.toLocaleString('en-US')} rows from {formatUtcDate(utcSeconds(split.test.start))}. With three classes, chance is
        0.333 balanced accuracy and about 1.099 log loss. Class accuracy is not trading profitability.
      </p>

      <div className="grid gap-4 px-3.5 lg:grid-cols-2">
        <div className="min-w-0">
          <div className="eyebrow mb-1.5">Model comparison — final test</div>
          <div className="overflow-x-auto rounded-md border">
            <table className="data-table">
              <thead><tr><th>Model</th><th className="text-right">Bal. acc.</th><th className="text-right">Log loss</th><th className="text-right">WF bal. acc.</th></tr></thead>
              <tbody>
                {model.comparison.map((row) => (
                  <tr key={row.modelType} className={cn(row.modelType === model.modelType && 'bg-accent/60')}>
                    <td className="text-foreground">{row.label}{row.modelType === model.modelType && <span className="text-primary"> · active</span>}</td>
                    <td className="num text-right">{fixed(row.test.balancedAccuracy)}</td>
                    <td className="num text-right">{fixed(row.test.logLoss, 4)}</td>
                    <td className="num text-right">{fixed(row.walkForwardMean.balancedAccuracy)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="min-w-0">
          <div className="eyebrow mb-1.5">Walk-forward folds — balanced accuracy</div>
          <div className="overflow-x-auto rounded-md border">
            <table className="data-table">
              <thead><tr><th>Fold</th><th>Evaluation period</th><th className="text-right">Model</th><th className="text-right">Baseline</th></tr></thead>
              <tbody>
                {walkForward.foldResults.map((fold) => (
                  <tr key={fold.fold}>
                    <td className="num">{fold.fold}</td>
                    <td className="num text-muted-foreground">{formatUtcDate(utcSeconds(fold.evaluationStart))} – {formatUtcDate(utcSeconds(fold.evaluationEnd))}</td>
                    <td className={cn('num text-right', fold.balancedAccuracy > fold.majorityBalancedAccuracy ? 'text-bull' : 'text-bear')}>{fixed(fold.balancedAccuracy)}</td>
                    <td className="num text-right text-muted-foreground">{fixed(fold.majorityBalancedAccuracy)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="min-w-0">
          <div className="eyebrow mb-1.5">Per-class metrics — final test</div>
          <div className="overflow-x-auto rounded-md border">
            <table className="data-table">
              <thead><tr><th>Class</th><th className="text-right">Precision</th><th className="text-right">Recall</th><th className="text-right">F1</th><th className="text-right">Support</th></tr></thead>
              <tbody>
                {CLASSES.map((name) => (
                  <tr key={name}>
                    <td className="num text-foreground">{name}</td>
                    <td className="num text-right">{fixed(metrics.test.perClass[name].precision)}</td>
                    <td className="num text-right">{fixed(metrics.test.perClass[name].recall)}</td>
                    <td className="num text-right">{fixed(metrics.test.perClass[name].f1)}</td>
                    <td className="num text-right text-muted-foreground">{metrics.test.perClass[name].support}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="min-w-0">
          <div className="eyebrow mb-1.5">Confusion matrix — final test (rows actual, columns predicted)</div>
          <div className="overflow-x-auto rounded-md border">
            <table className="data-table">
              <thead><tr><th />{CLASSES.map((name) => <th key={name} className="text-right">{name}</th>)}</tr></thead>
              <tbody>
                {CLASSES.map((name, i) => (
                  <tr key={name}>
                    <td className="num text-foreground">{name}</td>
                    {metrics.test.confusionMatrix[i].map((count, j) => (
                      <td key={j} className={cn('num text-right', i === j ? 'font-medium text-foreground' : 'text-muted-foreground')}>{count}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      <div className="px-3.5">
        <div className="eyebrow mb-1.5">Uncertainty and stability</div>
        {model.testConfidenceIntervals ? (
          <p className="text-[11px] leading-4 text-muted-foreground">
            {Math.round(model.testConfidenceIntervals.confidence * 100)}% block-bootstrap intervals on the test set (blocks of{' '}
            {model.testConfidenceIntervals.blockRows} rows, because neighbouring rows share most of their outcome): balanced accuracy{' '}
            <span className="num text-foreground">
              {fixed(model.testConfidenceIntervals.intervals.balancedAccuracy.lower)} – {fixed(model.testConfidenceIntervals.intervals.balancedAccuracy.upper)}
            </span>{' '}
            (chance 0.333); log-loss improvement over the baseline{' '}
            <span className="num text-foreground">
              {fixed(model.testConfidenceIntervals.intervals.logLossImprovement.lower, 4)} to {fixed(model.testConfidenceIntervals.intervals.logLossImprovement.upper, 4)}
            </span>
            {model.testConfidenceIntervals.intervals.logLossImprovement.lower <= 0 && ' — this includes zero, so an improvement is not established'}.
            {walkForward.stability && (
              <> Above chance in {walkForward.stability.foldsAboveChance} of {walkForward.stability.folds} walk-forward folds.</>
            )}
            {walkForward.featureImportanceStability && (
              <> Feature-importance ranking agreement between folds: {fixed(walkForward.featureImportanceStability.meanRankCorrelation, 2)} (1 = identical).</>
            )}
          </p>
        ) : (
          <p className="text-[11px] leading-4 text-muted-foreground">
            This model was trained before uncertainty intervals were added to the evaluation. Its headline metrics are point
            estimates only; retrain to see how much of the difference from the baseline is distinguishable from noise.
          </p>
        )}
      </div>

      <div className="px-3.5">
        <div className="eyebrow mb-1.5">Probability calibration</div>
        <p className="text-[11px] leading-4 text-muted-foreground">
          Method <span className="text-foreground">{model.calibration.method}</span>, fitted on the validation split only. Test log loss{' '}
          <span className="num text-foreground">{fixed(metrics.testUncalibrated.logLoss, 4)}</span> before →{' '}
          <span className="num text-foreground">{fixed(metrics.test.logLoss, 4)}</span> after; expected calibration error{' '}
          <span className="num text-foreground">{fixed(metrics.testUncalibrated.expectedCalibrationError, 4)}</span> →{' '}
          <span className="num text-foreground">{fixed(metrics.test.expectedCalibrationError, 4)}</span> (acceptable ≤ {model.calibration.maxAcceptableEce}).
          Quality: <span className={model.calibration.quality === 'ACCEPTABLE' ? 'text-foreground' : 'text-bear'}>{model.calibration.quality.toLowerCase()}</span>.
        </p>
      </div>
    </Panel>
  )
}
