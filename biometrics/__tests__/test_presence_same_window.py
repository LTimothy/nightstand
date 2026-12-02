"""Both sides are compared on ranges from the same second."""
import os
import sys
import unittest
import unittest.mock

import numpy as np

HERE = os.path.dirname(__file__)
sys.path.insert(0, HERE)
import stream_fixture  # noqa: F401,E402  (sets up paths, loggers and the db stub)
import stream_processor  # noqa: E402
from biometric_processor import _PresenceCoordinator  # noqa: E402


def _signal(amplitude):
    return np.linspace(0, amplitude, 500).astype(np.int32)


def _record(ts):
    samples = _signal(0)
    return {'type': 'piezo-dual', 'ts': ts, 'freq': 500, 'adc': 65, 'gain': 400,
            'left1': samples, 'left2': samples, 'right1': samples, 'right2': samples, 'seq': ts}


class TestSameWindow(unittest.TestCase):
    def test_left_is_not_judged_against_the_right_side_from_the_second_before(self):
        processor = stream_processor.StreamProcessor(_record(stream_fixture.START))
        decisions = []
        report = _PresenceCoordinator.report

        def spy(side, signal_range):
            decision = report(side, signal_range)
            decisions.append((side, decision))
            return decision

        with unittest.mock.patch.object(_PresenceCoordinator, 'report', side_effect=spy):
            processor.check_presence(_signal(100_000), _signal(2_000_000))
            decisions.clear()
            processor.check_presence(_signal(2_000_000), _signal(100_000))

        self.assertEqual(decisions[0], ('left', {'left': True, 'right': False}))
        self.assertEqual(decisions[1], ('right', {'left': True, 'right': False}))


if __name__ == '__main__':
    unittest.main()
