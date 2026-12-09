/**
 * Helpers for interpreting real FitFusion-AI backend video analysis responses
 * without fabricating metrics or medical claims.
 */

export function formatTimestampMMSS(seconds) {
  const sec = Math.max(0, Math.round(Number(seconds) || 0));
  const mins = Math.floor(sec / 60);
  const rem = sec % 60;
  return `${String(mins).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}

/**
 * Derive a documented status label solely from backend form_assessment & form_score.
 * Thresholds:
 * - insufficient_data => "Insufficient Data"
 * - >= 90 => "Excellent"
 * - 75..89 => "Good"
 * - < 75 => "Needs Improvement"
 */
export function getScoreStatusMeta(result) {
  const assessment = result?.form_assessment || {};
  if (assessment.insufficient_data || assessment.status === 'insufficient_data' || assessment.status === 'no_pose') {
    return {
      label: 'Insufficient Data',
      rule: 'Inadequate valid pose/repetition evidence',
      badgeCls: 'bg-white/10 text-white/75 border-white/20',
      ringColor: '#64748b',
      textColor: 'text-white/70',
    };
  }

  const score = Number(result?.form_score ?? 0);
  if (score >= 90) {
    return {
      label: 'Excellent',
      rule: 'Score ≥ 90/100',
      badgeCls: 'bg-emerald-500/20 text-emerald-300 border-emerald-400/45',
      ringColor: '#34d399',
      textColor: 'text-emerald-300',
    };
  }
  if (score >= 75) {
    return {
      label: 'Good',
      rule: 'Score 75–89/100',
      badgeCls: 'bg-sky-500/20 text-sky-300 border-sky-400/45',
      ringColor: '#38bdf8',
      textColor: 'text-sky-300',
    };
  }
  return {
    label: 'Needs Improvement',
    rule: 'Score < 75/100',
    badgeCls: 'bg-[#FF6A1A]/20 text-[#FF6A1A] border-[#FF6A1A]/50',
    ringColor: '#FF6A1A',
    textColor: 'text-[#FF6A1A]',
  };
}

const BIOMECHANICAL_CONTEXT = {
  low_back:
    'The hips dropped below the shoulder-to-ankle line, indicating core bracing loss during the hold.',
  high_back:
    'The hips rose above the shoulder-to-ankle line into a pike position, shifting load away from horizontal core alignment.',
  knee_too_tight:
    'The knees moved inward relative to ankle width during active descent or ascent.',
  knee_too_wide:
    'Knee spread exceeded the expected tracking ratio relative to ankle placement.',
  feet_too_tight:
    'Stance width was narrower than shoulder width, limiting base stability during squat depth.',
  feet_too_wide:
    'Stance width exceeded the configured upper shoulder-width ratio during the squat.',
  asymmetric_depth:
    'Left and right sides reached noticeably different bottom flexion angles.',
  asymmetric_form:
    'Left and right limbs moved asymmetrically beyond the configured threshold.',
  lean_back:
    'Torso backward lean was detected during the curl, shifting momentum away from isolated elbow flexion.',
  loose_upper_arm:
    'The upper arm drifted forward from vertical rather than staying anchored beside the torso.',
  peak_contraction:
    'Elbow flexion stopped short of the configured peak-contraction target angle.',
  knee_over_toe:
    'Forward front-knee travel exceeded the trained posture classifier boundary at bottom depth.',
  knee_angle:
    'Front or trailing knee angle fell outside the configured bottom-lunge target window.',
};

const DEFAULT_CORRECTIONS = {
  low_back: 'Brace your abs and glutes to hold your hips level with shoulders and ankles.',
  high_back: 'Lower your hips slightly until shoulders, hips, and ankles form a straight line.',
  knee_too_tight: 'Press your knees outward so they track over your mid-foot and ankles.',
  knee_too_wide: 'Keep knees aligned over your toes rather than flaring excessively wide.',
  feet_too_tight: 'Widen your stance closer to shoulder width before descending.',
  feet_too_wide: 'Bring your feet slightly closer toward shoulder width.',
  asymmetric_depth: 'Distribute weight evenly across both legs throughout the repetition.',
  asymmetric_form: 'Maintain balanced speed and range of motion on both sides.',
  lean_back: 'Keep your ribcage stacked over your hips and avoid swinging your torso back.',
  loose_upper_arm: 'Pin your elbows close to your sides throughout the curling motion.',
  peak_contraction: 'Curl slightly higher toward full bicep flexion before lowering.',
  knee_over_toe: 'Take a slightly longer stride and drop your hips straight down.',
  knee_angle: 'Aim for controlled depth near ~90° on both front and trailing knees.',
};

export function normalizeIssueDetail(detail, idx) {
  const ex = detail?.explain || {};
  const rawStage = detail?.stage || ex.stage || 'Form issue';
  const code = ex.code || rawStage.toLowerCase().replace(/[^a-z0-9]+/g, '_');
  const title = ex.title || rawStage.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
  const timestamp = Number(ex.timestamp_sec ?? detail?.timestamp ?? 0);

  return {
    id: `${code}-${timestamp}-${idx}`,
    code,
    title,
    stage: rawStage,
    bodyPart: ex.body_part || null,
    measuredLabel: ex.measured_label || null,
    measuredValue: ex.measured_value || null,
    expectedRange: ex.expected_range || null,
    severity: ex.severity || null,
    confidence: ex.confidence != null ? Number(ex.confidence) : null,
    whyItMatters:
      BIOMECHANICAL_CONTEXT[code] ||
      'Measured joint geometry or posture classification deviated from the configured exercise range.',
    correction: ex.correction || DEFAULT_CORRECTIONS[code] || 'Slow down and focus on full-range alignment.',
    timestampSec: timestamp,
    timestampLabel: formatTimestampMMSS(timestamp),
    frameUrl: detail?.frame || null,
  };
}

/**
 * Build prioritized, non-generic "How to Improve" recommendations strictly
 * from actual detected errors and incomplete repetitions in the backend result.
 */
export function buildCoachingRecommendations(result, normalizedIssues) {
  const recs = [];
  const byCode = new Map();

  for (const issue of normalizedIssues) {
    const existing = byCode.get(issue.code);
    if (existing) {
      existing.count += 1;
    } else {
      byCode.set(issue.code, {
        code: issue.code,
        title: issue.title,
        correction: issue.correction,
        severity: issue.severity || 'minor',
        count: 1,
        sampleMeasurement: issue.measuredValue
          ? `${issue.measuredLabel || 'Measured'}: ${issue.measuredValue}`
          : null,
      });
    }
  }

  // Also include penalty breakdown items if any error occurred on a rep without a snapshot entry
  const penalties = Array.isArray(result?.form_assessment?.penalty_breakdown)
    ? result.form_assessment.penalty_breakdown
    : [];
  for (const p of penalties) {
    if (!byCode.has(p.code)) {
      byCode.set(p.code, {
        code: p.code,
        title: p.label || p.code,
        correction: DEFAULT_CORRECTIONS[p.code] || 'Maintain consistent alignment throughout the full cycle.',
        severity: Number(p.penalty_per_rep) >= 25 ? 'major' : 'minor',
        count: Number(p.count || 1),
        sampleMeasurement: null,
      });
    } else {
      const cur = byCode.get(p.code);
      cur.count = Math.max(cur.count, Number(p.count || 1));
    }
  }

  const sorted = Array.from(byCode.values()).sort((a, b) => {
    const sevA = a.severity === 'major' ? 1 : 0;
    const sevB = b.severity === 'major' ? 1 : 0;
    if (sevB !== sevA) return sevB - sevA;
    return b.count - a.count;
  });

  for (const item of sorted) {
    recs.push({
      id: item.code,
      priority: item.severity === 'major' ? 'High Priority' : 'Technique Focus',
      title: item.title,
      action: item.correction,
      evidence: `${item.count} occurrence${item.count === 1 ? '' : 's'}${
        item.sampleMeasurement ? ` • ${item.sampleMeasurement}` : ''
      }`,
    });
  }

  const incompleteCount = Number(
    result?.form_assessment?.incomplete_reps ?? result?.incomplete_reps ?? 0
  );
  if (incompleteCount > 0) {
    recs.push({
      id: 'incomplete_rom',
      priority: 'Range of Motion',
      title: 'Complete Full-Cycle Repetitions',
      action: 'Reach the target bottom/flexion position and return fully to the starting posture before starting the next repetition.',
      evidence: `${incompleteCount} partial attempt${incompleteCount === 1 ? '' : 's'} excluded from completed reps`,
    });
  }

  return recs;
}
