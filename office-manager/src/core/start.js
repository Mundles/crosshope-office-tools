  } // end of lightningStep()

  // ---------- start ----------
  // Under node (the tests) there is no page: hand out the parts that need none, and stop.
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    if (typeof module !== 'undefined' && module.exports) {
      module.exports = {
        VERSION: VERSION, CLIPS: CLIPS, PRACTICE: PRACTICE,
        tc: tc, isoDate: isoDate, t12: t12, usDate: usDate,
        parseVob: parseVob, parsePrescreen: parsePrescreen, textToLines: textToLines, pickContract: pickContract, idKind: idKind,
        isStraightMedicaid: isStraightMedicaid, programType: programType, requestedProgram: requestedProgram, programRule: programRule,
        CONTRACTS: CONTRACTS, ruleProgram: ruleProgram, isOutpatient: isOutpatient, OP_SUB: OP_SUB, OP_LABEL: OP_LABEL,
        samePerson: samePerson, dayBefore: dayBefore, chatMessage: chatMessage, checkInsuranceChange: checkInsuranceChange,
        evaluateChart: evaluateChart, pdfText: pdfText,
        parsePayerRows: parsePayerRows, parsePayerView: parsePayerView, parseDemographicAddress: parseDemographicAddress, subscriberAddressFilled: subscriberAddressFilled, parseEmergency: parseEmergency,
        pickPrimaryDiagnosis: pickPrimaryDiagnosis, parseConsents: parseConsents, pickNextAppointment: pickNextAppointment,
        leftPage: leftPage,
        mcAbsence: mcAbsence, mcAbsenceText: mcAbsenceText, mcPrevWeekday: mcPrevWeekday, mcStatus: mcStatus, mcAwayBefore: mcAwayBefore, mcCleanReason: mcCleanReason, mcHoliday: mcHoliday, MC_REASONS: MC_REASONS,
        attNameKey: attNameKey, attShort: attShort, attProgram: attProgram, parseEnrolledRows: parseEnrolledRows, parseAttendedRows: parseAttendedRows, pickSessions: pickSessions, parseSessionRoster: parseSessionRoster, joinAttendance: joinAttendance, admissionStartedAfter: admissionStartedAfter, ATT_PROGRAMS: ATT_PROGRAMS,
        DR_PAYORS: DR_PAYORS, drBucket: drBucket, drIsTest: drIsTest, drFirstLast: drFirstLast, drStaffFirst: drStaffFirst, drIsTrish: drIsTrish, drService: drService, drSkipDoc: drSkipDoc, drIsVisit: drIsVisit, drPayorChanged: drPayorChanged, drAssessed: drAssessed, drDcReason: drDcReason, drAbsReason: drAbsReason,
        drSerial: drSerial, drFileName: drFileName, drSubject: drSubject, drMailBody: drMailBody, drComposeUrl: drComposeUrl, drMailto: drMailto, drLayout: drLayout, drSheet1: drSheet1, drSheet2: drSheet2, drWorkbook: drWorkbook, drCrc: drCrc, DR_TO: DR_TO, DR_CC: DR_CC,
        LD_F: LD_F, LD_SHARE: LD_SHARE, LD_DELEGATE: LD_DELEGATE, LD_BLANK_SHA256: LD_BLANK_SHA256, LD_BLANK_PATH: LD_BLANK_PATH, ldDate: ldDate, ldCardName: ldCardName, ldPlain: ldPlain, ldBlueKind: ldBlueKind, ldMissing: ldMissing, ldFieldValues: ldFieldValues, ldFileName: ldFileName, ldFill: ldFill, ldSha256: ldSha256,
        practiceOn: practiceOn, guard: guard, isWrite: isWrite, savesWhenOpened: savesWhenOpened, fieldNames: fieldNames, chotFetch: chotFetch, press: press, guardOpen: guardOpen
      };
    }
    return;
  }
  if (location.hostname === 'restaurabh.sharepoint.com') { sharepointLetter(); return; }
  if (location.hostname === 'chtc.lightningstep.com') lightningStep();
})();
