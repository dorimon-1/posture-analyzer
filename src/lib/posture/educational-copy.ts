import type { DeviationId } from './types';

export const NON_DIAGNOSTIC_DISCLAIMER =
  'This report describes what the camera measured. It is not a medical diagnosis.';

export interface EducationalCopyEntry {
  effects: string[];
  causes: string[];
}

const DEFAULT_COPY: Record<DeviationId, EducationalCopyEntry> = {
  upper_body_rotation: {
    effects: [
      'Can distribute load unevenly across the shoulders, upper back, and rib cage during standing and walking.',
      'May limit symmetrical thoracic rotation during overhead reaches, carrying, or rotational sports.',
      'Often pairs with compensatory tension along one side of the neck or shoulder blade.',
    ],
    causes: [
      'Habitually sitting angled toward an off-center monitor, desk, or steering wheel.',
      'One-sided daily habits such as carrying a bag on the same shoulder or favoring one dominant arm.',
      'Asymmetrical rotational sports or repetitive unilateral work patterns.',
    ],
  },
  lower_body_rotation: {
    effects: [
      'May shift weight unevenly between the left and right hips, knees, and feet when standing.',
      'Can encourage subtle stride-length differences during walking or running.',
      'Sometimes accompanied by uneven stiffness around the outer hip or lower back.',
    ],
    causes: [
      'Standing with one foot consistently staggered slightly forward of the other.',
      'Habitually crossing the same leg while seated or leaning into one hip when standing.',
      'Asymmetrical hip mobility or strength between the left and right sides.',
    ],
  },
  thoracic_misalignment: {
    effects: [
      'Shifts the center of mass of the rib cage away from the midpoint of the pelvis.',
      'Can increase muscular effort on the opposite side of the trunk to maintain upright balance.',
      'May make one shoulder appear lower or closer to the hip on the leaning side.',
    ],
    causes: [
      'Habitually leaning onto one armrest, desk edge, or hip while sitting or standing.',
      'Carrying heavy bags, backpacks, or equipment consistently on one side.',
      'Side-to-side differences in trunk flexibility or habitual weight-bearing.',
    ],
  },
  head_tilt: {
    effects: [
      'Places uneven resting length on the side neck and upper-shoulder muscles.',
      'Can contribute to upper-neck fatigue during prolonged reading or screen work.',
      'May visually pair with a slightly raised shoulder on the opposite side.',
    ],
    causes: [
      'Tilting the head while viewing off-center screens, phones, or reading material.',
      'Cradling a phone between the ear and shoulder or sleeping with uneven pillow support.',
      'Habitual visual or balance preferences that subtly favor one head angle.',
    ],
  },
  rounded_shoulders: {
    effects: [
      'Draws the shoulders forward relative to the rib cage and encourages inward rotation of the upper arms.',
      'Can tighten the chest and front shoulder tissues while lengthening the upper-back muscles.',
      'May reduce comfortable overhead reaching range and upright chest expansion.',
    ],
    causes: [
      'Extended desk, laptop, smartphone, or driving posture with the arms reaching forward.',
      'Training routines that emphasize chest and front-shoulder pressing over upper-back pulling.',
      'Prolonged slouched seating with limited mid-back support.',
    ],
  },
  forward_head: {
    effects: [
      'Moves the weight of the head ahead of the shoulder line, increasing leverage on the neck and upper back.',
      'Commonly associated with stiffness at the base of the neck and across the upper shoulders.',
      'Frequently co-occurs with rounded shoulders and mid-back rounding.',
    ],
    causes: [
      'Looking down or leaning forward toward monitors, laptops, tablets, or smartphones.',
      'Low monitor height or dim lighting that encourages craning the chin forward.',
      'Long periods of driving or seated work without periodic posture resets.',
    ],
  },
  shoulder_imbalance: {
    effects: [
      'Creates a visible height difference across the shoulder girdle from front and back views.',
      'Can lead to asymmetric tension across the upper trapezius and neck.',
      'May alter how straps, collars, or carried loads rest across the shoulders.',
    ],
    causes: [
      'Carrying a bag, purse, or backpack routinely on one preferred shoulder.',
      'Working with an uneven mouse arm height or leaning onto one elbow at a desk.',
      'Dominant-arm work or sports habits that recruit one upper shoulder more heavily.',
    ],
  },
  hip_imbalance: {
    effects: [
      'Produces a slight lateral tilt across the pelvis during upright standing.',
      'May accompany subtle compensations higher up the trunk or lower down at the knees and ankles.',
      'Can create an impression of uneven trouser hems or weight-bearing bias.',
    ],
    causes: [
      'Habitually standing with weight shifted onto one leg ("hip hanging").',
      'Sitting on a thick wallet, uneven cushion, or with one leg tucked underneath.',
      'Side-to-side differences in hip stability, flexibility, or footwear wear.',
    ],
  },
  knee_alignment: {
    effects: [
      'Outward bowing of the knees shifts load slightly more toward the inner aspect of the knee joint.',
      'May change how the ankles and outer edges of the shoes absorb standing and walking forces.',
      'Can be noticeable as a wider gap between the knees when the ankles stand close together.',
    ],
    causes: [
      'Natural individual variation in leg-bone geometry and hip rotation.',
      'Standing habits that lock the knees or roll weight toward the outer borders of the feet.',
      'Muscle balance patterns between the outer-hip abductors and inner-thigh adductors.',
    ],
  },
  swayback_posture: {
    effects: [
      'Shifts the pelvis ahead of the shoulder-to-ankle plumb line while the upper torso leans back.',
      'Can place passive stretch on the front of the hips and uneven loading through the lower back.',
      'Often pairs with locked knees and relaxed abdominal engagement during prolonged standing.',
    ],
    causes: [
      'Habitually standing for long periods while resting into the front of the hip joints.',
      'Slumped sitting habits that carry over into a relaxed standing stance.',
      'Endurance fatigue in the core and gluteal muscles during upright standing.',
    ],
  },
};

const DIRECTION_SPECIFIC_COPY: Partial<Record<string, EducationalCopyEntry>> = {
  'knee_alignment:valgus': {
    effects: [
      'Inward angling of the knees draws the kneecaps closer together relative to the hip-ankle line.',
      'May shift standing and walking load more toward the inner arches of the feet and outer knee line.',
      'Can become more pronounced during squats, stairs, or single-leg balance tasks.',
    ],
    causes: [
      'Natural variation in pelvic width and femur angle alongside habitual foot arch flattening.',
      'Reduced outer-hip (gluteal) endurance allowing the thighs to drift slightly inward.',
      'Worn footwear or standing habits that let the ankles roll inward.',
    ],
  },
  'knee_alignment:asymmetric': {
    effects: [
      'Shows differing frontal knee angles between the left and right legs during standing.',
      'May reflect uneven weight distribution or rotational stance differences side to side.',
      'Can contribute to asymmetric shoe-sole wear over time.',
    ],
    causes: [
      'Standing with more weight loaded onto one leg or with one foot turned out further than the other.',
      'Side-to-side differences in hip rotation, ankle mobility, or footwear support.',
      'Compensation from an asymmetric hip or foot stance during photo capture.',
    ],
  },
  'forward_head:retracted': {
    effects: [
      'Positions the ears slightly behind the vertical shoulder line in the side profile.',
      'Can reflect an overly braced upper-neck posture or compensatory backward lean of the upper torso.',
      'May create mild stiffness in the front of the neck or upper back if held rigidly.',
    ],
    causes: [
      'Actively pulling the head back or standing stiffly at attention during photo capture.',
      'Compensating for a forward-shifted upper chest or swayback rib-cage angle.',
      'Habitual chin-tuck holding beyond a relaxed neutral balance.',
    ],
  },
  'swayback_posture:posterior_pelvic_shift': {
    effects: [
      'Positions the pelvis behind the shoulder-to-ankle line with a noticeable forward lean of the trunk.',
      'Shifts more standing demand onto the lower-back extensors and backs of the thighs.',
      'May make the hips appear pushed backward relative to the heels and shoulders.',
    ],
    causes: [
      'Habitually hinging slightly forward at the hips while standing or reaching.',
      'Tightness along the front of the hips or compensatory forward torso balance.',
      'Standing stance adaptation while looking forward or balancing weight toward the toes.',
    ],
  },
};

/**
 * Retrieve static, non-diagnostic curated educational copy for a deviation and direction.
 */
export function getEducationalCopy(id: DeviationId, direction: string): EducationalCopyEntry {
  if (id === 'knee_alignment') {
    if (direction === 'valgus' || direction === 'valgus_left' || direction === 'valgus_right') {
      return DIRECTION_SPECIFIC_COPY['knee_alignment:valgus']!;
    }
    if (direction === 'asymmetric') {
      return DIRECTION_SPECIFIC_COPY['knee_alignment:asymmetric']!;
    }
  }
  const exact = DIRECTION_SPECIFIC_COPY[`${id}:${direction}`];
  if (exact) return exact;
  return DEFAULT_COPY[id];
}
