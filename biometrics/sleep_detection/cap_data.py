"""
This module processes capacitance sensor data to detect presence and establish baselines
for sleep detection.

Key functionalities:
- Loads capacitance sensor data into a Pandas DataFrame.
- Creates and saves baseline values for capacitance sensors to improve sleep detection accuracy.
- Detects presence based on capacitance changes using rolling window analysis.
- Supports baseline calibration for each bed side (`left` and `right`).
- Uses efficient vectorized operations for fast presence detection.

Usage:
- Use `load_cap_df(data, side)` to load raw capacitance sensor data.
- Use `create_cap_baseline_from_cap_df(merged_df, start_time, end_time, side)` to establish a baseline.
- Use `detect_presence_cap(merged_df, cap_baseline, side)` to determine presence intervals.
"""

import json
import hashlib
import math
import os
import sqlite3
import tempfile
import pandas as pd
from datetime import datetime
import calibration
from data_types import *
from get_logger import get_logger
from insufficient_data import InsufficientDataError

logger = get_logger()

LEFT_CAP_BASE_LINE_FILE_PATH = f'{logger.folder_path}left_cap_baseline.json'
RIGHT_CAP_BASELINE_FILE_PATH = f'{logger.folder_path}right_cap_baseline.json'
pd.set_option('display.width', 300)
pd.set_option('display.max_columns', 50)


def create_cap_baseline_from_cap_df(merged_df: pd.DataFrame, start_time: datetime, end_time: datetime, side: Side, min_std: float = 1) -> CapBaseline:
    # min_std floors the per-sensor std used later as a z-score denominator in
    # detect_presence_cap, so a calibration window that happens to be
    # unusually still doesn't produce a near-zero std and blow the presence
    # math up. The floor needs to sit above the sensor's real noise ceiling
    # but well below a genuine occupied-vs-empty delta, and that scale
    # depends on hardware: Pod 5's capSense2 records get pair-averaged down
    # to small values (out/cen/in typically land in the 9-25 range; see
    # load_raw_files._normalize_cap_sense2), while older capSense hardware
    # reports raw values in the hundreds to low thousands (see the
    # CapSenseData example in data_types.py). A floor of 5 was tuned for the
    # older, larger scale; against real Pod 5 data (a confirmed-occupied overnight
    # recording, both sides) the real per-sensor std during a genuinely empty
    # bed measured 0.03-0.85, so a floor of 5 dominated every sensor's z-score
    # denominator by 2-3 orders of magnitude and suppressed real occupied-vs-
    # empty deltas of several units down to z-sums that never crossed
    # detect_presence_cap's occupancy_threshold: cap presence fired on 0.0-
    # 0.1% of confirmed-occupied samples that night instead of ~90-99%.
    # min_std=1 sits with margin above the measured empty-bed noise ceiling
    # (~0.85) on this hardware while restoring real sensitivity; verified
    # against that recording in biometrics/__tests__/test_cap_presence.py.
    # If this code ever runs against genuine legacy capSense hardware again,
    # this default will need to be re-derived for that value scale.
    logger.debug(f'Creating baseline for capacitance sensors...')
    filtered_df = merged_df[start_time:end_time]
    logger.debug(f'filtered_df: \n{filtered_df.describe()}')
    cap_baseline = {}
    for sensor in [f'{side}_out', f'{side}_cen', f'{side}_in']:
        cap_baseline[sensor] = {
            "mean": filtered_df[sensor].mean(),
            "std": max(filtered_df[sensor].std(), min_std)
        }

    logger.debug(f'cap_baseline: \n{json.dumps(cap_baseline, indent=4)}')
    return cap_baseline


# capSense2 writes -1.0 on every value of a side when it has no reading, so
# all three pair means read -1.0 in that row.
CAP_SENTINEL = -1.0


def summed_delta_noise(window_df: pd.DataFrame, side: Side) -> float:
    """Std of the summed out/cen/in reading over an empty window, rows with a missing or negative value left out.

    The capacitance presence detector thresholds that sum, so this is the
    noise it sees on an empty bed. 0.0 when the window is too thin to say.
    A -1.0 in only some raw values averages into its pair and halves that
    channel, so rows flagged {side}_no_reading by load_cap_df are left out too.
    """
    values = window_df[[f'{side}_out', f'{side}_cen', f'{side}_in']]
    # capSense2's -1.0 and any negative placeholder count are not readings.
    keep = ((values >= 0) & values.notna()).all(axis=1)
    if f'{side}_no_reading' in window_df:
        keep &= ~window_df[f'{side}_no_reading'].astype(bool)
    values = values[keep]
    if len(values) < 2:
        return 0.0
    noise = float(values.sum(axis=1).std())
    return noise if math.isfinite(noise) else 0.0


def reading_means(window_df: pd.DataFrame, side: Side) -> dict:
    """Each channel's mean over an empty window, negative placeholder counts left out.

    A channel with no reading is left out, so its plain mean stands for it.
    """
    means = {}
    for channel in ('out', 'cen', 'in'):
        values = window_df[f'{side}_{channel}']
        mean = float(values[values >= 0].mean())
        if math.isfinite(mean):
            means[channel] = mean
    return means


# Still written alongside the calibration store for one release. An instant
# rollback swaps to a tree that reads these files, so dropping them early
# would silently lose calibration with no visible cause. Remove one release
# after the store ships.
def save_baseline(side: Side, cap_baseline: dict):
    if side == 'right':
        file_path = RIGHT_CAP_BASELINE_FILE_PATH
    else:
        file_path = LEFT_CAP_BASE_LINE_FILE_PATH
    logger.debug(f'Saving {side} side cap_baseline to {file_path}')

    descriptor, temporary = tempfile.mkstemp(dir=os.path.dirname(file_path))
    try:
        with os.fdopen(descriptor, 'w') as json_file:
            json.dump(cap_baseline, json_file, indent=4, allow_nan=False)
            json_file.flush()
            os.fsync(json_file.fileno())
        os.replace(temporary, file_path)
        directory = os.open(os.path.dirname(file_path), os.O_RDONLY | os.O_DIRECTORY)
        try:
            os.fsync(directory)
        finally:
            os.close(directory)
    finally:
        if os.path.exists(temporary):
            os.unlink(temporary)


def load_baseline(side: Side, cap_formats=None):
    """Read Nightstand baselines, checking format and normalization when tagged.

    Untagged baselines keep the behavior of earlier Nightstand versions.
    Incompatible provenance returns None, so analysis uses piezo.
    A legacy file can be read while the calibration store is unavailable.
    """
    try:
        profile = calibration.get_profile(side, 'cap')
    except sqlite3.Error as e:
        logger.warning(f'Calibration store read failed for the {side} side, falling back to the legacy file: {e}')
        profile = None

    observed = calibration.observed_cap_format(cap_formats)

    def usable(payload):
        return calibration.provenance_matches(payload, observed) and calibration.valid_channels(payload, side)

    if profile is not None:
        return profile['payload'] if usable(profile['payload']) else None

    file_path = RIGHT_CAP_BASELINE_FILE_PATH if side == 'right' else LEFT_CAP_BASE_LINE_FILE_PATH
    try:
        if calibration.import_legacy_baseline(side, file_path):
            imported = calibration.get_profile(side, 'cap')
            if imported is not None:
                return imported['payload'] if usable(imported['payload']) else None
    except (sqlite3.Error, OSError, ValueError, TypeError) as e:
        logger.warning(f'Could not import the legacy {side} baseline: {e}')

    try:
        with open(file_path, 'rb') as source:
            data = source.read()
        payload = calibration.baseline_payload(json.loads(data), hashlib.sha256(data).hexdigest())
        if usable(payload):
            return payload
    except (OSError, ValueError, TypeError):
        pass

    logger.warning(
        f'No capSense baseline for the {side} side yet. Calibration runs '
        'automatically once the sensors record a stretch of empty bed. '
        'Stored provenance must match the records being analyzed.'
    )
    return None


def load_cap_df(data: Data, side: Side, expected_row_count=None, with_no_reading=False) -> pd.DataFrame:
    """with_no_reading adds {side}_no_reading: a raw value of the row was
    missing (Pod 5 capSense2). Movement skips those rows, and so does the
    calibrator's summed_delta_noise."""
    logger.debug('Loading cap df...')
    return check_cap_df(cap_frame(data, side, with_no_reading), expected_row_count)


def cap_frame(data: Data, side: Side, with_no_reading=False) -> pd.DataFrame:
    df = pd.DataFrame(data['cap_senses'], columns=['ts', side])

    df[f'{side}_out'] = df[side].str['out']
    df[f'{side}_cen'] = df[side].str['cen']
    df[f'{side}_in'] = df[side].str['in']
    if with_no_reading:
        df[f'{side}_no_reading'] = df[side].str.get('no_reading').eq(True)

    df.drop(columns=[side], inplace=True)

    # Sort, parse, set index in one pass
    df.sort_values('ts', kind='stable', inplace=True)
    df['ts'] = pd.to_datetime(df['ts'])
    df.set_index('ts', inplace=True)
    return df


def check_cap_df(df: pd.DataFrame, expected_row_count=None) -> pd.DataFrame:
    logger.debug(f'Capacitance rows loaded: {df.shape[0]:,}')
    if expected_row_count is not None:
        row_count = df.shape[0]
        if row_count / expected_row_count < 0.80:
            logger.warning(f'Potentially missing cap rows! Expected: {expected_row_count:,} Loaded: {row_count:,} ({row_count / expected_row_count * 100:0.0f}%)')

    if df.empty:
        raise InsufficientDataError('No capacitance rows found for the requested window (cap_senses RAW data missing or not yet archived)')

    logger.debug(f'Loaded cap df time range: {df.index[0]} -> {df.index[-1]}')
    return df


def detect_presence_cap(
        merged_df: pd.DataFrame,
        cap_baseline,
        side: Side,
        occupancy_threshold: int = 50,
        rolling_seconds=120,
        threshold_percent=0.75,
        clean=True
) -> pd.DataFrame:
    logger.debug('Detecting cap presence...')
    # Vectorized sensor deltas (removes the need for _sensor_delta row-wise function):
    merged_df[f'{side}_combined'] = (
            (merged_df[f'{side}_out'] - cap_baseline[f'{side}_out']['mean']) / cap_baseline[f'{side}_out']['std']
            + (merged_df[f'{side}_cen'] - cap_baseline[f'{side}_cen']['mean']) / cap_baseline[f'{side}_cen']['std']
            + (merged_df[f'{side}_in'] - cap_baseline[f'{side}_in']['mean']) / cap_baseline[f'{side}_in']['std']
    )

    merged_df[f'cap_{side}_occupied'] = (merged_df[f'{side}_combined'] > occupancy_threshold).astype(int)

    threshold_count = math.ceil(threshold_percent * rolling_seconds)

    # Rolling presence detection
    merged_df[f'cap_{side}_occupied'] = (
            merged_df[f'cap_{side}_occupied']
            .rolling(window=rolling_seconds, min_periods=1)
            .sum()
            >= threshold_count
    ).astype(int)

    logger.debug(f'Cap baseline for {side} side:')
    logger.debug(json.dumps(cap_baseline, indent=4))
    logger.debug(f'Presence df: \n{merged_df.describe()}')
    if clean:
        merged_df.drop(columns=[f'{side}_combined', f'{side}_out', f'{side}_cen', f'{side}_in'], inplace=True)
    return merged_df
