module.exports = {
  grades: {
    10: process.env.ROLE_GRADE_10,
    11: process.env.ROLE_GRADE_11,
    12: process.env.ROLE_GRADE_12,
  },
  instructional: process.env.ROLE_INSTRUCTIONAL,
  campusLeadership: process.env.ROLE_CAMPUS_LEADERSHIP,
  guidanceCounselor: process.env.ROLE_GUIDANCE_COUNSELOR,
  officeSecretary: process.env.ROLE_OFFICE_SECRETARY,
  districtTeam: process.env.ROLE_DISTRICT_TEAM || '1586516266754248755',
  disciplineTeam: ['1586516648221872168', '1586516785971073155'],
  operationsAP: ['1586517555122667570', '1586516554135380098'],
  officeManager: process.env.ROLE_OFFICE_MANAGER,
};
